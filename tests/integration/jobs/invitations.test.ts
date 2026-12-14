import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/server/auth/viewer";
import {
  ConflictError,
  DemoRestrictedError,
  EmailNotVerifiedError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
} from "@/server/errors";
import { logger } from "@/server/logger";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { NotificationModel } from "@/server/models/notification";
import { ProposalModel } from "@/server/models/proposal";
import { expireDueInvitations, isInvitationExpired } from "@/server/services/invitations/expiry";
import { countPendingInvitations, getInviteDialogData, listFreelancerInvitations } from "@/server/services/invitations/read";
import {
  ALREADY_APPLIED_TO_JOB_MESSAGE,
  ALREADY_INVITED_MESSAGE,
  respondToInvitation,
  sendInvitation,
} from "@/server/services/invitations/service";
import { submitProposal } from "@/server/services/proposals/service";
import { createJob, createJobInvitation, createProposal, daysFromNow } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { clientMember, freelancerMember, notificationsOf, proposalValues, supportViewOf } from "./helpers";

// Messaging (F6) is another slice: the invitation only needs its two §22 functions.
const messaging = vi.hoisted(() => ({
  conversationId: "64b7f0c2a1b2c3d4e5f60799",
  ensureConversation: vi.fn(async () => ({ conversationId: "64b7f0c2a1b2c3d4e5f60799" })),
  postSystemMessage: vi.fn(async () => undefined),
}));
vi.mock("@/server/services/messaging/service", () => ({
  ensureConversation: messaging.ensureConversation,
  postSystemMessage: messaging.postSystemMessage,
}));

setupTestDatabase();

beforeEach(() => {
  messaging.ensureConversation.mockClear();
  messaging.postSystemMessage.mockClear();
});

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE = { page: 1, pageSize: 20 };

async function invitationSetup() {
  const client = await clientMember();
  const job = await createJob({ client: client.user._id });
  const freelancer = await freelancerMember();
  return { client, job, freelancer, jobId: job._id.toHexString() };
}

function invite(actor: Actor, jobId: Types.ObjectId | string, freelancerId: string, message: string | null = null) {
  return sendInvitation(actor, { jobId: String(jobId), freelancerId, message });
}

async function statusOf(invitationId: Types.ObjectId | string) {
  return (await JobInvitationModel.findById(invitationId).orFail().lean()).status;
}

describe("sendInvitation", () => {
  it("invites a freelancer with a public profile, tells them and posts it in their conversation", async () => {
    const { client, job, freelancer, jobId } = await invitationSetup();
    const before = Date.now();

    const result = await invite(client.actor, jobId, freelancer.id, "Your booking work is close to what we need.");
    expect(result.conversationId).toBe(messaging.conversationId);
    const invitation = await JobInvitationModel.findById(result.invitationId).orFail().lean();
    expect(invitation).toMatchObject({
      status: "PENDING",
      message: "Your booking work is close to what we need.",
      isDemo: false,
    });
    expect(invitation.client.toHexString()).toBe(client.id);
    expect(invitation.freelancer.toHexString()).toBe(freelancer.id);
    const lifetime = invitation.expiresAt.getTime() - before;
    expect(lifetime).toBeGreaterThanOrEqual(14 * DAY_MS);
    expect(lifetime).toBeLessThan(14 * DAY_MS + 60_000);

    const notices = await notificationsOf(freelancer.user._id, "INVITATION_RECEIVED");
    expect(notices).toHaveLength(1);
    expect(notices[0]?.link).toBe("/dashboard/invitations");
    expect(notices[0]?.body).toContain(job.title);
    expect(messaging.ensureConversation).toHaveBeenCalledWith({
      participantIds: [client.id, freelancer.id],
      context: { type: "INVITATION", jobId },
      isDemo: false,
    });
    expect(messaging.postSystemMessage).toHaveBeenCalledWith(messaging.conversationId, expect.stringContaining(job.title));
  });

  it("keeps the invitation when the conversation can't be started", async () => {
    const { client, freelancer, jobId } = await invitationSetup();
    messaging.ensureConversation.mockRejectedValueOnce(new Error("Messaging is unavailable."));
    const logged = vi.spyOn(logger, "error").mockImplementation(() => undefined);

    const result = await invite(client.actor, jobId, freelancer.id);
    expect(result.conversationId).toBeNull();
    expect(await statusOf(result.invitationId)).toBe("PENDING");
    expect(logged).toHaveBeenCalledWith(
      "invitations.conversation_failed",
      expect.objectContaining({ invitationId: result.invitationId }),
    );
    expect(messaging.postSystemMessage).not.toHaveBeenCalled();
  });

  it("refuses a second invitation and freelancers who already applied", async () => {
    const { client, job, freelancer, jobId } = await invitationSetup();
    await invite(client.actor, jobId, freelancer.id);
    const duplicate = await catchError(invite(client.actor, jobId, freelancer.id));
    expect(duplicate).toBeInstanceOf(ConflictError);
    expect((duplicate as ConflictError).message).toBe(ALREADY_INVITED_MESSAGE);

    const applicant = await freelancerMember();
    await createProposal({ job: job._id, freelancer: applicant.user._id });
    const applied = await catchError(invite(client.actor, jobId, applicant.id));
    expect(applied).toBeInstanceOf(ConflictError);
    expect((applied as ConflictError).message).toBe(ALREADY_APPLIED_TO_JOB_MESSAGE);

    // A freelancer who withdrew may be invited back.
    const withdrew = await freelancerMember();
    await createProposal({ job: job._id, freelancer: withdrew.user._id, status: "WITHDRAWN" });
    await invite(client.actor, jobId, withdrew.id);
    expect(await JobInvitationModel.countDocuments()).toBe(2);
  });

  it("invites only to the client's own open jobs and only freelancers who are available", async () => {
    const { client, freelancer, jobId } = await invitationSetup();
    const someoneElsesJob = await createJob();
    const closedJob = await createJob({ client: client.user._id, status: "CLOSED" });
    const privateProfile = await freelancerMember({}, { visibility: "PRIVATE" });
    const suspended = await freelancerMember({ status: "SUSPENDED" });
    const demoFreelancer = await freelancerMember({ isDemo: true });
    const anotherClient = await clientMember();
    const unverified = await clientMember({ emailVerified: false });
    const unverifiedJob = await createJob({ client: unverified.user._id });

    expect(await catchError(invite(client.actor, someoneElsesJob._id, freelancer.id))).toBeInstanceOf(NotFoundError);
    expect(await catchError(invite(client.actor, closedJob._id, freelancer.id))).toBeInstanceOf(ConflictError);
    expect(await catchError(invite(client.actor, jobId, privateProfile.id))).toBeInstanceOf(ConflictError);
    expect(await catchError(invite(client.actor, jobId, suspended.id))).toBeInstanceOf(ConflictError);
    expect(await catchError(invite(client.actor, jobId, demoFreelancer.id))).toBeInstanceOf(DemoRestrictedError);
    expect(await catchError(invite(client.actor, jobId, anotherClient.id))).toBeInstanceOf(NotFoundError);
    expect(await catchError(invite(client.actor, jobId, client.id))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(invite(unverified.actor, unverifiedJob._id, freelancer.id))).toBeInstanceOf(EmailNotVerifiedError);
    expect(await catchError(invite(freelancer.actor, jobId, privateProfile.id))).toBeInstanceOf(ForbiddenError);

    expect(await JobInvitationModel.countDocuments()).toBe(0);
    expect(await NotificationModel.countDocuments()).toBe(0);
    expect(messaging.ensureConversation).not.toHaveBeenCalled();
  });

  it("allows each client 30 invitations a day", async () => {
    const { client, job, freelancer, jobId } = await invitationSetup();
    await JobInvitationModel.insertMany(
      Array.from({ length: 30 }, () => ({
        job: job._id,
        client: client.user._id,
        freelancer: new Types.ObjectId(),
        message: null,
        status: "PENDING" as const,
        expiresAt: daysFromNow(14),
        isDemo: false,
      })),
    );

    const limited = await catchError(invite(client.actor, jobId, freelancer.id));
    expect(limited).toBeInstanceOf(RateLimitedError);
    expect((limited as RateLimitedError).retryAfterSec).toBeGreaterThan(0);
    expect(await JobInvitationModel.countDocuments({ freelancer: freelancer.user._id })).toBe(0);

    // A day later the allowance is back.
    await JobInvitationModel.collection.updateMany(
      { client: client.user._id },
      { $set: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } },
    );
    await invite(client.actor, jobId, freelancer.id);
    expect(await JobInvitationModel.countDocuments({ freelancer: freelancer.user._id })).toBe(1);
  });
});

describe("respondToInvitation", () => {
  it("accepting sends the freelancer to the apply page and the proposal links the invitation", async () => {
    const { client, job, freelancer, jobId } = await invitationSetup();
    const { invitationId } = await invite(client.actor, jobId, freelancer.id);

    const result = await respondToInvitation(freelancer.actor, invitationId, "ACCEPT");
    expect(result).toEqual({
      invitationId,
      status: "ACCEPTED",
      applyHref: `/jobs/${job.slug}/apply?invitation=${invitationId}`,
    });
    const stored = await JobInvitationModel.findById(invitationId).orFail().lean();
    expect(stored.status).toBe("ACCEPTED");
    expect(stored.respondedAt).toBeInstanceOf(Date);
    expect(await respondToInvitation(freelancer.actor, invitationId, "ACCEPT")).toEqual(result);

    const { proposalId } = await submitProposal(freelancer.actor, proposalValues(job._id, { invitationId }));
    const proposal = await ProposalModel.findById(proposalId).orFail().lean();
    expect(proposal.invitation?.toHexString()).toBe(invitationId);
    expect(await notificationsOf(client.user._id, "INVITATION_RESPONDED")).toHaveLength(0);
  });

  it("declining tells the client and can't be undone", async () => {
    const { client, freelancer, jobId } = await invitationSetup();
    const { invitationId } = await invite(client.actor, jobId, freelancer.id);

    expect(await respondToInvitation(freelancer.actor, invitationId, "DECLINE")).toEqual({
      invitationId,
      status: "DECLINED",
      applyHref: null,
    });
    const notices = await notificationsOf(client.user._id, "INVITATION_RESPONDED");
    expect(notices).toHaveLength(1);
    expect(notices[0]?.link).toBe(`/client/jobs/${jobId}?tab=invite`);
    expect(notices[0]?.title).toBe(`${freelancer.user.fullName} declined your invitation`);

    expect(await catchError(respondToInvitation(freelancer.actor, invitationId, "ACCEPT"))).toBeInstanceOf(ConflictError);
    expect(await statusOf(invitationId)).toBe("DECLINED");
  });

  it("refuses expired invitations and records the expiry", async () => {
    const { job, freelancer } = await invitationSetup();
    const invitation = await createJobInvitation({ job: job._id, freelancer: freelancer.user._id, expiresAt: daysFromNow(-1) });

    const error = await catchError(respondToInvitation(freelancer.actor, invitation._id.toHexString(), "ACCEPT"));
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).message).toBe("This invitation has expired.");
    expect(await statusOf(invitation._id)).toBe("EXPIRED");
  });

  it("lets only the invited freelancer answer, and accepts only while the job is open", async () => {
    const { client, job, freelancer, jobId } = await invitationSetup();
    const { invitationId } = await invite(client.actor, jobId, freelancer.id);
    const other = await freelancerMember();

    expect(await catchError(respondToInvitation(other.actor, invitationId, "ACCEPT"))).toBeInstanceOf(NotFoundError);
    expect(await catchError(respondToInvitation(client.actor, invitationId, "DECLINE"))).toBeInstanceOf(ForbiddenError);

    await JobModel.updateOne({ _id: job._id }, { $set: { status: "CLOSED" } });
    expect(await catchError(respondToInvitation(freelancer.actor, invitationId, "ACCEPT"))).toBeInstanceOf(ConflictError);
    expect(await statusOf(invitationId)).toBe("PENDING");
    expect((await respondToInvitation(freelancer.actor, invitationId, "DECLINE")).status).toBe("DECLINED");
  });
});

describe("invitation expiry and reads", () => {
  it("treats pending invitations past their expiry as expired", async () => {
    const now = new Date();
    expect(isInvitationExpired({ status: "PENDING", expiresAt: new Date(now.getTime() - 1) }, now)).toBe(true);
    expect(isInvitationExpired({ status: "PENDING", expiresAt: new Date(now.getTime() + DAY_MS) }, now)).toBe(false);
    expect(isInvitationExpired({ status: "EXPIRED", expiresAt: new Date(now.getTime() + DAY_MS) }, now)).toBe(true);
    expect(isInvitationExpired({ status: "ACCEPTED", expiresAt: new Date(now.getTime() - DAY_MS) }, now)).toBe(false);

    const freelancer = await freelancerMember();
    const overdue = await createJobInvitation({ freelancer: freelancer.user._id, expiresAt: daysFromNow(-1) });
    const current = await createJobInvitation({ freelancer: freelancer.user._id });
    const otherFreelancers = await createJobInvitation({ expiresAt: daysFromNow(-1) });
    expect(await expireDueInvitations({ freelancer: freelancer.user._id })).toBe(1);
    expect(await statusOf(overdue._id)).toBe("EXPIRED");
    expect(await statusOf(current._id)).toBe("PENDING");
    expect(await statusOf(otherFreelancers._id)).toBe("PENDING");
  });

  it("lists a freelancer's invitations by tab, reading overdue ones as expired without writing", async () => {
    const freelancer = await freelancerMember();
    const pending = await createJobInvitation({ freelancer: freelancer.user._id });
    const overdue = await createJobInvitation({ freelancer: freelancer.user._id, expiresAt: daysFromNow(-2) });
    await createJobInvitation({ freelancer: freelancer.user._id, status: "DECLINED", respondedAt: new Date() });

    const own = await listFreelancerInvitations(freelancer.actor, "pending", PAGE);
    expect(own.page.items.map((item) => item.id)).toEqual([pending._id.toHexString()]);
    expect(own.page.items[0]?.job.acceptingProposals).toBe(true);
    expect(own.counts).toEqual({ pending: 1, responded: 1, expired: 1 });

    for (const viewer of [freelancer.actor, supportViewOf(freelancer)]) {
      const expired = await listFreelancerInvitations(viewer, "expired", PAGE);
      expect(expired.page.items.map((item) => [item.id, item.status])).toEqual([[overdue._id.toHexString(), "EXPIRED"]]);
    }
    expect(await statusOf(overdue._id)).toBe("PENDING");
    expect(await countPendingInvitations(freelancer.actor)).toBe(1);
  });

  it("marks jobs the freelancer was already invited to or applied for in the invite dialog", async () => {
    const client = await clientMember();
    const invitedJob = await createJob({ client: client.user._id });
    const appliedJob = await createJob({ client: client.user._id });
    const freeJob = await createJob({ client: client.user._id });
    await createJob({ client: client.user._id, status: "CLOSED" });
    const freelancer = await freelancerMember();
    await createJobInvitation({ job: invitedJob._id, freelancer: freelancer.user._id });
    await createProposal({ job: appliedJob._id, freelancer: freelancer.user._id });

    const dialog = await getInviteDialogData(client.actor, freelancer.id);
    expect(dialog).toMatchObject({ realmMismatch: false, freelancerUnavailable: false });
    expect(Object.fromEntries(dialog.jobs.map((job) => [job.id, job.unavailableReason]))).toEqual({
      [invitedJob._id.toHexString()]: "INVITED",
      [appliedJob._id.toHexString()]: "APPLIED",
      [freeJob._id.toHexString()]: null,
    });

    const demoFreelancer = await freelancerMember({ isDemo: true });
    expect(await getInviteDialogData(client.actor, demoFreelancer.id)).toEqual({
      jobs: [],
      realmMismatch: true,
      freelancerUnavailable: false,
    });
    const hidden = await freelancerMember({}, { visibility: "PRIVATE" });
    expect(await getInviteDialogData(client.actor, hidden.id)).toEqual({
      jobs: [],
      realmMismatch: false,
      freelancerUnavailable: true,
    });
  });
});
