import "server-only";
import type { Types } from "mongoose";
import {
  INVITATION_TTL_DAYS,
  INVITATIONS_PER_DAY,
  type InvitationResponse,
  type SendInvitationInput,
} from "@/lib/validation/invitations";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import {
  ConflictError,
  EmailNotVerifiedError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
} from "@/server/errors";
import { logger } from "@/server/logger";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel, type JobAttrs } from "@/server/models/job";
import { JobInvitationModel, type JobInvitationAttrs } from "@/server/models/job-invitation";
import { ProposalModel } from "@/server/models/proposal";
import { UserModel } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { assertSameDataRealm } from "@/server/security/demo-guard";
import { ensureConversation, postSystemMessage } from "@/server/services/messaging/service";
import { CHANGED_UNDERNEATH, assertPermission, clientDisplayName, isDuplicateKeyError } from "@/server/services/jobs/shared";
import { isInvitationExpired } from "./expiry";
import type { RespondToInvitationResult } from "./types";

/**
 * Job invitations (F4, docs/ARCHITECTURE.md §8 jobInvitations).
 *
 * A client invites a freelancer with a public profile to one of their open
 * jobs; the invitation lasts 14 days. Expiry is lazy: a PENDING invitation
 * past `expiresAt` reads as EXPIRED and is written as EXPIRED when touched.
 * Accepting sends the freelancer to the apply page (the proposal links the
 * invitation); declining tells the client.
 */

type LeanInvitation = LeanDocument<JobInvitationAttrs>;
type LeanJob = LeanDocument<JobAttrs>;

const DAY_MS = 24 * 60 * 60 * 1000;

export const ALREADY_INVITED_MESSAGE = "You have already invited this freelancer to this job.";
export const ALREADY_APPLIED_TO_JOB_MESSAGE = "This freelancer has already applied to this job.";

export function applyHrefFor(jobSlug: string, invitationId: string): string {
  return `/jobs/${jobSlug}/apply?invitation=${invitationId}`;
}

/** 30 invitations per client per rolling 24 hours, counted from the invitations actually sent. */
async function assertInvitationQuota(clientId: Types.ObjectId, now: Date): Promise<void> {
  const since = new Date(now.getTime() - DAY_MS);
  const recent = await JobInvitationModel.find({ client: clientId, createdAt: { $gt: since } })
    .sort({ createdAt: 1 })
    .select({ createdAt: 1 })
    .limit(INVITATIONS_PER_DAY)
    .lean();
  if (recent.length < INVITATIONS_PER_DAY) return;
  const oldest = recent[0];
  const retryAfterSec = oldest ? Math.max(1, Math.ceil((oldest.createdAt.getTime() + DAY_MS - now.getTime()) / 1000)) : 3600;
  throw new RateLimitedError(
    retryAfterSec,
    `You can send up to ${INVITATIONS_PER_DAY} invitations a day. Try again later.`,
  );
}

export interface SendInvitationResult {
  invitationId: string;
  conversationId: string | null;
}

/** Invites a freelancer with a public profile to one of the actor's open jobs. */
export async function sendInvitation(actor: Actor, input: SendInvitationInput): Promise<SendInvitationResult> {
  assertPermission(actor, "invitation.send", "Only client accounts can invite freelancers.");
  if (!actor.emailVerified) throw new EmailNotVerifiedError("Verify your email address to invite freelancers.");
  if (!isObjectIdString(input.jobId)) throw new NotFoundError("Job not found.");
  if (!isObjectIdString(input.freelancerId)) throw new NotFoundError("Freelancer not found.");
  await connectDB();

  const clientId = toObjectId(actor.id);
  const job = await JobModel.findOne({ _id: toObjectId(input.jobId), client: clientId, deletedAt: null }).lean<LeanJob>();
  if (!job) throw new NotFoundError("Job not found.");
  assertSameDataRealm(actor, job);
  if (job.status !== "OPEN" || job.moderation?.status === "REMOVED") {
    throw new ConflictError("You can only invite freelancers to open jobs.");
  }

  const freelancerId = toObjectId(input.freelancerId);
  if (freelancerId.equals(clientId)) throw new ForbiddenError("You can't invite yourself.");
  const [freelancer, profile] = await Promise.all([
    UserModel.findOne({ _id: freelancerId, deletedAt: null }).select({ role: 1, status: 1, isDemo: 1, fullName: 1 }).lean(),
    FreelancerProfileModel.findOne({ user: freelancerId }).select({ visibility: 1 }).lean(),
  ]);
  if (!freelancer || freelancer.role !== "FREELANCER") throw new NotFoundError("Freelancer not found.");
  assertSameDataRealm(actor, { isDemo: Boolean(freelancer.isDemo) });
  if (freelancer.status !== "ACTIVE" || profile?.visibility !== "PUBLIC") {
    throw new ConflictError("This freelancer isn't available for invitations right now.");
  }

  const [applied, invited] = await Promise.all([
    ProposalModel.exists({ job: job._id, freelancer: freelancerId, status: { $ne: "WITHDRAWN" } }),
    JobInvitationModel.exists({ job: job._id, freelancer: freelancerId }),
  ]);
  if (applied) throw new ConflictError(ALREADY_APPLIED_TO_JOB_MESSAGE);
  if (invited) throw new ConflictError(ALREADY_INVITED_MESSAGE);

  const now = new Date();
  await assertInvitationQuota(clientId, now);
  const clientName = await clientDisplayName(clientId);
  const message = input.message?.trim() || null;

  const invitationId = await withTransaction(async (session) => {
    let created: Types.ObjectId;
    try {
      const [doc] = await JobInvitationModel.create(
        [
          {
            job: job._id,
            client: clientId,
            freelancer: freelancerId,
            message,
            status: "PENDING",
            expiresAt: new Date(now.getTime() + INVITATION_TTL_DAYS * DAY_MS),
            isDemo: job.isDemo,
          },
        ],
        { session },
      );
      if (!doc) throw new Error("Invitation was not created.");
      created = doc._id;
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new ConflictError(ALREADY_INVITED_MESSAGE);
      throw error;
    }
    await notify({
      userId: freelancerId.toHexString(),
      type: "INVITATION_RECEIVED",
      title: `${clientName} invited you to a job`,
      body: `${clientName} invited you to apply to "${job.title}".${message ? `\n\n${message}` : ""}`,
      link: "/dashboard/invitations",
      data: { jobId: job._id.toHexString(), invitationId: created.toHexString() },
      email: { subject: `Invitation: ${job.title}`, category: "PROPOSALS" },
      session,
    });
    return created;
  });

  let conversationId: string | null = null;
  try {
    const conversation = await ensureConversation({
      participantIds: [actor.id, freelancerId.toHexString()],
      context: { type: "INVITATION", jobId: job._id.toHexString() },
      isDemo: job.isDemo,
    });
    conversationId = conversation.conversationId;
    await postSystemMessage(
      conversationId,
      `${clientName} invited you to apply to "${job.title}".${message ? `\n\n${message}` : ""}`,
    );
  } catch (error) {
    // The invitation stands; the conversation can still be started from either profile.
    logger.error("invitations.conversation_failed", { invitationId: invitationId.toHexString(), error });
  }

  logger.info("invitations.sent", { invitationId: invitationId.toHexString(), jobId: job._id.toHexString() });
  return { invitationId: invitationId.toHexString(), conversationId };
}

/**
 * ACCEPT marks the invitation accepted and returns the apply page; DECLINE
 * marks it declined and tells the client. Expired invitations can't be
 * answered.
 */
export async function respondToInvitation(
  actor: Actor,
  invitationId: string,
  response: InvitationResponse,
): Promise<RespondToInvitationResult> {
  assertPermission(actor, "invitation.respond", "Only the invited freelancer can answer this invitation.");
  if (!actor.emailVerified) throw new EmailNotVerifiedError("Verify your email address to answer invitations.");
  if (!isObjectIdString(invitationId)) throw new NotFoundError("Invitation not found.");
  await connectDB();
  const invitation = await JobInvitationModel.findById(toObjectId(invitationId)).lean<LeanInvitation>();
  if (!invitation || invitation.freelancer.toHexString() !== actor.id) throw new NotFoundError("Invitation not found.");
  assertSameDataRealm(actor, invitation);

  const now = new Date();
  if (isInvitationExpired(invitation, now)) {
    if (invitation.status === "PENDING") {
      await JobInvitationModel.updateOne({ _id: invitation._id, status: "PENDING" }, { $set: { status: "EXPIRED" } });
    }
    throw new ConflictError("This invitation has expired.");
  }

  const job = await JobModel.findById(invitation.job).select({ slug: 1, title: 1, status: 1, deletedAt: 1, moderation: 1 }).lean();
  if (!job) throw new NotFoundError("Job not found.");
  const id = invitation._id.toHexString();

  if (response === "ACCEPT") {
    if (job.deletedAt || job.status !== "OPEN" || job.moderation?.status === "REMOVED") {
      throw new ConflictError("This job is no longer accepting proposals.");
    }
    if (invitation.status === "ACCEPTED") return { invitationId: id, status: "ACCEPTED", applyHref: applyHrefFor(job.slug, id) };
    if (invitation.status !== "PENDING") throw new ConflictError("You have already answered this invitation.");
    const updated = await JobInvitationModel.findOneAndUpdate(
      { _id: invitation._id, status: "PENDING", expiresAt: { $gt: now } },
      { $set: { status: "ACCEPTED", respondedAt: now } },
      { returnDocument: "after" },
    ).lean<LeanInvitation>();
    if (!updated) throw new ConflictError(CHANGED_UNDERNEATH);
    return { invitationId: id, status: "ACCEPTED", applyHref: applyHrefFor(job.slug, id) };
  }

  if (invitation.status !== "PENDING") throw new ConflictError("You have already answered this invitation.");
  await withTransaction(async (session) => {
    const updated = await JobInvitationModel.findOneAndUpdate(
      { _id: invitation._id, status: "PENDING", expiresAt: { $gt: now } },
      { $set: { status: "DECLINED", respondedAt: now } },
      { returnDocument: "after", session },
    ).lean<LeanInvitation>();
    if (!updated) throw new ConflictError(CHANGED_UNDERNEATH);
    await notify({
      userId: invitation.client.toHexString(),
      type: "INVITATION_RESPONDED",
      title: `${actor.fullName} declined your invitation`,
      body: `${actor.fullName} declined your invitation to apply to "${job.title}".`,
      link: `/client/jobs/${invitation.job.toHexString()}?tab=invite`,
      data: { jobId: invitation.job.toHexString(), invitationId: id },
      email: { subject: `Invitation declined: ${job.title}`, category: "PROPOSALS" },
      session,
    });
  });
  return { invitationId: id, status: "DECLINED", applyHref: null };
}
