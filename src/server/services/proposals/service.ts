import "server-only";
import type { ClientSession, QueryFilter, Types } from "mongoose";
import type { ProposalStatus } from "@/lib/domain/enums";
import { formatMoney, MAX_AMOUNT_MINOR, toMinor } from "@/lib/money";
import {
  PROPOSAL_ATTACHMENTS_MAX,
  PROPOSAL_BID_MIN_RUPEES,
  PROPOSAL_COVER_LETTER_MAX,
  PROPOSAL_COVER_LETTER_MIN,
  PROPOSAL_DELIVERY_DAYS_MAX,
  PROPOSAL_DELIVERY_DAYS_MIN,
  PROPOSAL_PORTFOLIO_MAX,
  type ClientNoteInput,
  type ProposalFormValues,
  type RejectProposalInput,
  type SubmitProposalInput,
  type UpdateProposalInput,
  type WithdrawProposalInput,
} from "@/lib/validation/proposals";
import type { Actor } from "@/server/auth/viewer";
import { assertCanSubmitProposal } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, EmailNotVerifiedError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { JobModel, type JobAttrs } from "@/server/models/job";
import { JobInvitationModel, type JobInvitationAttrs } from "@/server/models/job-invitation";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ProposalModel, type ProposalAttrs } from "@/server/models/proposal";
import { notify } from "@/server/notifications";
import { assertSameDataRealm } from "@/server/security/demo-guard";
import {
  ACTIVE_PROPOSAL_STATUSES,
  CHANGED_UNDERNEATH,
  assertPermission,
  clientDisplayName,
  isDuplicateKeyError,
  loadFreelancerSummaries,
  toFileRefAttrs,
} from "@/server/services/jobs/shared";
import { attachFileContext, getOwnedFileRefs, type FileRefDTO } from "@/server/storage";
import type { ProposalHireDTO } from "./types";

/**
 * Proposals (F4, docs/ARCHITECTURE.md §8 proposals, §22).
 *
 *   SUBMITTED ⇄ SHORTLISTED ──acceptProposalForContract──▶ ACCEPTED
 *        │            │                                     │ revertAcceptedProposal
 *        ├────────────┴──reject──▶ REJECTED                 ▼
 *        └────────────┴──withdraw──▶ WITHDRAWN ──re-apply──▶ SUBMITTED (same document)
 *
 * Every change is a conditional update on the status the actor saw and
 * appends to `statusHistory`; losing a race raises a ConflictError.
 * `job.proposalCount` counts proposals that have not been withdrawn.
 */

type LeanProposal = LeanDocument<ProposalAttrs>;
type LeanJob = LeanDocument<JobAttrs>;
type LeanInvitation = LeanDocument<JobInvitationAttrs>;

export const ALREADY_APPLIED_MESSAGE = "You have already applied to this job";

const BID_MIN_MINOR = toMinor(PROPOSAL_BID_MIN_RUPEES);

function proposalNotFound(): NotFoundError {
  return new NotFoundError("Proposal not found.");
}

function bidSuffix(bidType: ProposalAttrs["bidType"]): string {
  return bidType === "HOURLY" ? " an hour" : "";
}

function assertProposalFields(input: ProposalFormValues): void {
  const fieldErrors: Record<string, string[]> = {};
  const coverLetter = input.coverLetter.trim();
  if (coverLetter.length < PROPOSAL_COVER_LETTER_MIN || coverLetter.length > PROPOSAL_COVER_LETTER_MAX) {
    fieldErrors.coverLetter = [`Write ${PROPOSAL_COVER_LETTER_MIN} to ${PROPOSAL_COVER_LETTER_MAX} characters.`];
  }
  if (!Number.isInteger(input.bidAmount) || input.bidAmount < BID_MIN_MINOR || input.bidAmount > MAX_AMOUNT_MINOR) {
    fieldErrors.bidAmount = [`Enter a bid from ${formatMoney(BID_MIN_MINOR)} to ${formatMoney(MAX_AMOUNT_MINOR)}.`];
  }
  if (
    !Number.isInteger(input.deliveryDays) ||
    input.deliveryDays < PROPOSAL_DELIVERY_DAYS_MIN ||
    input.deliveryDays > PROPOSAL_DELIVERY_DAYS_MAX
  ) {
    fieldErrors.deliveryDays = [`Enter a number from ${PROPOSAL_DELIVERY_DAYS_MIN} to ${PROPOSAL_DELIVERY_DAYS_MAX}.`];
  }
  if (input.attachmentIds.length > PROPOSAL_ATTACHMENTS_MAX) {
    fieldErrors.attachmentIds = [`Attach at most ${PROPOSAL_ATTACHMENTS_MAX} files.`];
  }
  if (Object.keys(fieldErrors).length > 0) throw new ValidationError(undefined, fieldErrors);
}

/** The freelancer's own portfolio projects that still exist, in the order given. */
async function resolvePortfolioRefs(actor: Actor, ids: readonly string[]): Promise<Types.ObjectId[]> {
  const unique = [...new Set(ids.map((id) => id.toLowerCase()))];
  if (unique.length > PROPOSAL_PORTFOLIO_MAX) {
    throw new ValidationError(undefined, { portfolioRefs: [`Choose at most ${PROPOSAL_PORTFOLIO_MAX} portfolio projects.`] });
  }
  if (unique.length === 0) return [];
  if (!unique.every(isObjectIdString)) {
    throw new ValidationError(undefined, { portfolioRefs: ["One of the portfolio projects is invalid. Choose it again."] });
  }
  const refs = unique.map(toObjectId);
  const found = await PortfolioProjectModel.countDocuments({ _id: { $in: refs }, freelancer: toObjectId(actor.id), deletedAt: null });
  if (found !== refs.length) {
    throw new ValidationError(undefined, {
      portfolioRefs: ["One of the portfolio projects is no longer in your portfolio. Remove it and try again."],
    });
  }
  return refs;
}

async function resolveAttachments(actor: Actor, ids: readonly string[]): Promise<FileRefDTO[]> {
  return getOwnedFileRefs(actor, ids, { purposes: ["PROPOSAL_ATTACHMENT"], field: "attachmentIds" });
}

async function loadProposal(proposalId: string, session: ClientSession | null = null): Promise<LeanProposal | null> {
  if (!isObjectIdString(proposalId)) return null;
  await connectDB();
  return ProposalModel.findById(toObjectId(proposalId)).session(session).lean<LeanProposal>();
}

/** A proposal on one of the actor's jobs (the client side). */
async function loadProposalAsClient(actor: Actor, proposalId: string, session: ClientSession | null = null): Promise<LeanProposal> {
  assertPermission(actor, "proposal.review", "Only the client who posted the job can review its proposals.");
  const proposal = await loadProposal(proposalId, session);
  if (!proposal || proposal.client.toHexString() !== actor.id) throw proposalNotFound();
  assertSameDataRealm(actor, proposal);
  return proposal;
}

/** One of the actor's own proposals (the freelancer side). */
async function loadOwnProposal(actor: Actor, proposalId: string): Promise<LeanProposal> {
  assertPermission(actor, "proposal.manage_own", "Only the freelancer who sent a proposal can change it.");
  const proposal = await loadProposal(proposalId);
  if (!proposal || proposal.freelancer.toHexString() !== actor.id) throw proposalNotFound();
  assertSameDataRealm(actor, proposal);
  return proposal;
}

async function loadJobTitle(jobId: Types.ObjectId): Promise<Pick<LeanJob, "_id" | "title" | "slug" | "status">> {
  const job = await JobModel.findById(jobId).select({ title: 1, slug: 1, status: 1 }).lean();
  if (!job) throw new NotFoundError("Job not found.");
  return job;
}

/**
 * Moves a proposal from the status the actor saw to `to`, appending to the
 * history. Throws a ConflictError when someone else changed it first.
 */
async function transitionProposal(options: {
  proposal: LeanProposal;
  allowedFrom: readonly ProposalStatus[];
  to: ProposalStatus;
  by: string;
  set?: Partial<Pick<ProposalAttrs, "contract">>;
  session: ClientSession | null;
  conflictMessage: string;
}): Promise<LeanProposal> {
  const { proposal, allowedFrom, to, by, set, session } = options;
  if (!allowedFrom.includes(proposal.status)) throw new ConflictError(options.conflictMessage);
  const updated = await ProposalModel.findOneAndUpdate(
    { _id: proposal._id, status: proposal.status },
    {
      $set: { status: to, ...set },
      $push: { statusHistory: { status: to, at: new Date(), by: toObjectId(by) } },
    },
    { returnDocument: "after", session },
  ).lean<LeanProposal>();
  if (!updated) throw new ConflictError(CHANGED_UNDERNEATH);
  return updated;
}

/**
 * The freelancer's invitation to the job, if it is still usable (pending and
 * not past its expiry, or already accepted). A pending invitation found past
 * its expiry is marked EXPIRED on the way (lazy expiry).
 */
async function usableInvitation(jobId: Types.ObjectId, freelancerId: Types.ObjectId, now: Date): Promise<LeanInvitation | null> {
  const invitation = await JobInvitationModel.findOne({ job: jobId, freelancer: freelancerId }).lean<LeanInvitation>();
  if (!invitation) return null;
  if (invitation.status === "ACCEPTED") return invitation;
  if (invitation.status !== "PENDING") return null;
  if (invitation.expiresAt.getTime() <= now.getTime()) {
    await JobInvitationModel.updateOne({ _id: invitation._id, status: "PENDING" }, { $set: { status: "EXPIRED" } });
    return null;
  }
  return invitation;
}

// Freelancer side --------------------------------------------------------------------------

export interface SubmitProposalResult {
  proposalId: string;
  jobId: string;
  /** True when a withdrawn proposal was reused. */
  reapplied: boolean;
}

/**
 * Sends a proposal for an open job. Re-applying after a withdrawal reuses the
 * withdrawn document; any other existing proposal is a conflict.
 */
export async function submitProposal(actor: Actor, input: SubmitProposalInput): Promise<SubmitProposalResult> {
  assertPermission(actor, "proposal.create", "Only freelancer accounts can send proposals.");
  if (!actor.emailVerified) throw new EmailNotVerifiedError("Verify your email address to send proposals.");
  await assertCanSubmitProposal(actor);

  if (!isObjectIdString(input.jobId)) throw new NotFoundError("Job not found.");
  await connectDB();
  const job = await JobModel.findOne({ _id: toObjectId(input.jobId), deletedAt: null }).lean<LeanJob>();
  if (!job || job.moderation?.status === "REMOVED") throw new NotFoundError("Job not found.");
  if (job.client.toHexString() === actor.id) throw new ForbiddenError("You can't apply to your own job.");
  assertSameDataRealm(actor, job);
  if (job.status !== "OPEN") throw new ConflictError("This job is no longer accepting proposals.");

  const freelancerId = toObjectId(actor.id);
  const now = new Date();
  const invitation = await usableInvitation(job._id, freelancerId, now);
  if (job.visibility === "INVITE_ONLY" && !invitation) {
    throw new ForbiddenError("This job is open to invited freelancers only.");
  }

  assertProposalFields(input);
  const portfolioRefs = await resolvePortfolioRefs(actor, input.portfolioRefs);
  const attachments = await resolveAttachments(actor, input.attachmentIds);

  const existing = await ProposalModel.findOne({ job: job._id, freelancer: freelancerId })
    .select({ _id: 1, status: 1 })
    .lean();
  if (existing && existing.status !== "WITHDRAWN") throw new ConflictError(ALREADY_APPLIED_MESSAGE);

  const content = {
    coverLetter: input.coverLetter.trim(),
    bidAmount: input.bidAmount,
    bidType: job.budgetType,
    deliveryDays: input.deliveryDays,
    portfolioRefs,
    attachments: attachments.map(toFileRefAttrs),
    invitation: invitation?._id ?? null,
  };
  const historyEntry = { status: "SUBMITTED" as const, at: now, by: freelancerId };

  const proposalId = await withTransaction(async (session) => {
    const counted = await JobModel.updateOne(
      { _id: job._id, status: "OPEN", deletedAt: null },
      { $inc: { proposalCount: 1 } },
      { session: session ?? undefined },
    );
    if (counted.modifiedCount !== 1) throw new ConflictError("This job is no longer accepting proposals.");

    let id: Types.ObjectId;
    if (existing) {
      const reused = await ProposalModel.findOneAndUpdate(
        { _id: existing._id, freelancer: freelancerId, status: "WITHDRAWN" },
        { $set: { ...content, status: "SUBMITTED", contract: null }, $push: { statusHistory: historyEntry } },
        { returnDocument: "after", session },
      ).lean<LeanProposal>();
      if (!reused) throw new ConflictError(ALREADY_APPLIED_MESSAGE);
      id = reused._id;
    } else {
      try {
        const [created] = await ProposalModel.create(
          [
            {
              ...content,
              job: job._id,
              freelancer: freelancerId,
              client: job.client,
              status: "SUBMITTED",
              statusHistory: [historyEntry],
              isDemo: job.isDemo,
            },
          ],
          { session: session ?? undefined },
        );
        if (!created) throw new Error("Proposal was not created.");
        id = created._id;
      } catch (error) {
        if (isDuplicateKeyError(error)) throw new ConflictError(ALREADY_APPLIED_MESSAGE);
        throw error;
      }
    }

    if (invitation?.status === "PENDING") {
      await JobInvitationModel.updateOne(
        { _id: invitation._id, status: "PENDING" },
        { $set: { status: "ACCEPTED", respondedAt: now } },
        { session: session ?? undefined },
      );
    }
    await attachFileContext(actor, input.attachmentIds, { type: "PROPOSAL", id: id.toHexString() }, session);
    await notify({
      userId: job.client.toHexString(),
      type: "PROPOSAL_RECEIVED",
      title: `New proposal for ${job.title}`,
      body: `${actor.fullName} sent a proposal with a bid of ${formatMoney(input.bidAmount)}${bidSuffix(job.budgetType)}, delivered in ${input.deliveryDays} ${input.deliveryDays === 1 ? "day" : "days"}.`,
      link: `/client/jobs/${job._id.toHexString()}?tab=applicants&proposal=${id.toHexString()}`,
      data: { jobId: job._id.toHexString(), proposalId: id.toHexString() },
      email: { subject: `New proposal: ${job.title}`, category: "PROPOSALS" },
      session,
    });
    return id;
  });

  logger.info("proposals.submitted", { proposalId: proposalId.toHexString(), jobId: job._id.toHexString(), reapplied: Boolean(existing) });
  return { proposalId: proposalId.toHexString(), jobId: job._id.toHexString(), reapplied: Boolean(existing) };
}

/** Edits a proposal the client has not acted on yet (SUBMITTED). */
export async function updateProposal(actor: Actor, input: UpdateProposalInput): Promise<{ proposalId: string; jobId: string }> {
  const proposal = await loadOwnProposal(actor, input.proposalId);
  if (proposal.status !== "SUBMITTED") {
    throw new ConflictError("You can only edit a proposal before the client acts on it.");
  }
  assertProposalFields(input);
  const portfolioRefs = await resolvePortfolioRefs(actor, input.portfolioRefs);
  const attachments = await resolveAttachments(actor, input.attachmentIds);
  const job = await loadJobTitle(proposal.job);

  await withTransaction(async (session) => {
    const updated = await ProposalModel.findOneAndUpdate(
      { _id: proposal._id, freelancer: proposal.freelancer, status: "SUBMITTED" },
      {
        $set: {
          coverLetter: input.coverLetter.trim(),
          bidAmount: input.bidAmount,
          deliveryDays: input.deliveryDays,
          portfolioRefs,
          attachments: attachments.map(toFileRefAttrs),
        },
      },
      { returnDocument: "after", session },
    ).lean<LeanProposal>();
    if (!updated) throw new ConflictError(CHANGED_UNDERNEATH);
    await attachFileContext(actor, input.attachmentIds, { type: "PROPOSAL", id: proposal._id.toHexString() }, session);
    await notify({
      userId: proposal.client.toHexString(),
      type: "SYSTEM",
      title: "A proposal was updated",
      body: `${actor.fullName} updated their proposal for "${job.title}". The bid is now ${formatMoney(input.bidAmount)}${bidSuffix(proposal.bidType)}.`,
      link: `/client/jobs/${proposal.job.toHexString()}?tab=applicants&proposal=${proposal._id.toHexString()}`,
      data: { jobId: proposal.job.toHexString(), proposalId: proposal._id.toHexString() },
      email: false,
      session,
    });
  });
  return { proposalId: proposal._id.toHexString(), jobId: proposal.job.toHexString() };
}

/** SUBMITTED or SHORTLISTED → WITHDRAWN. The freelancer may apply again while the job is open. */
export async function withdrawProposal(actor: Actor, input: WithdrawProposalInput): Promise<{ proposalId: string; jobId: string }> {
  const proposal = await loadOwnProposal(actor, input.proposalId);
  const job = await loadJobTitle(proposal.job);
  const reason = input.reason?.trim() || null;

  await withTransaction(async (session) => {
    await transitionProposal({
      proposal,
      allowedFrom: ACTIVE_PROPOSAL_STATUSES,
      to: "WITHDRAWN",
      by: actor.id,
      session,
      conflictMessage: "Only proposals that are still under review can be withdrawn.",
    });
    await JobModel.updateOne({ _id: proposal.job, proposalCount: { $gt: 0 } }, { $inc: { proposalCount: -1 } }, { session: session ?? undefined });
    await notify({
      userId: proposal.client.toHexString(),
      type: "PROPOSAL_WITHDRAWN",
      title: `${actor.fullName} withdrew a proposal`,
      body: `${actor.fullName} withdrew their proposal for "${job.title}".${reason ? ` Reason: ${reason}` : ""}`,
      link: `/client/jobs/${proposal.job.toHexString()}?tab=applicants`,
      data: { jobId: proposal.job.toHexString(), proposalId: proposal._id.toHexString() },
      email: { subject: `Proposal withdrawn: ${job.title}`, category: "PROPOSALS" },
      session,
    });
  });
  return { proposalId: proposal._id.toHexString(), jobId: proposal.job.toHexString() };
}

// Client side ------------------------------------------------------------------------------

export interface ReviewResult {
  proposalId: string;
  jobId: string;
  status: ProposalStatus;
}

/** SUBMITTED → SHORTLISTED; the freelancer is told. */
export async function shortlistProposal(actor: Actor, proposalId: string): Promise<ReviewResult> {
  const proposal = await loadProposalAsClient(actor, proposalId);
  const [job, clientName] = await Promise.all([loadJobTitle(proposal.job), clientDisplayName(proposal.client)]);
  const updated = await withTransaction(async (session) => {
    const result = await transitionProposal({
      proposal,
      allowedFrom: ["SUBMITTED"],
      to: "SHORTLISTED",
      by: actor.id,
      session,
      conflictMessage: proposal.status === "SHORTLISTED" ? "This proposal is already on your shortlist." : "Only new proposals can be shortlisted.",
    });
    await notify({
      userId: proposal.freelancer.toHexString(),
      type: "PROPOSAL_SHORTLISTED",
      title: "Your proposal was shortlisted",
      body: `${clientName} shortlisted your proposal for "${job.title}".`,
      link: `/dashboard/applications/${proposal._id.toHexString()}`,
      data: { jobId: proposal.job.toHexString(), proposalId: proposal._id.toHexString() },
      email: { subject: `Shortlisted: ${job.title}`, category: "PROPOSALS" },
      session,
    });
    return result;
  });
  return { proposalId: updated._id.toHexString(), jobId: updated.job.toHexString(), status: updated.status };
}

/** SHORTLISTED → SUBMITTED. Not announced to the freelancer: the shortlist is the client's working list. */
export async function unshortlistProposal(actor: Actor, proposalId: string): Promise<ReviewResult> {
  const proposal = await loadProposalAsClient(actor, proposalId);
  const updated = await withTransaction((session) =>
    transitionProposal({
      proposal,
      allowedFrom: ["SHORTLISTED"],
      to: "SUBMITTED",
      by: actor.id,
      session,
      conflictMessage: "Only shortlisted proposals can be moved back.",
    }),
  );
  return { proposalId: updated._id.toHexString(), jobId: updated.job.toHexString(), status: updated.status };
}

/** SUBMITTED or SHORTLISTED → REJECTED, with an optional message to the freelancer. */
export async function rejectProposal(actor: Actor, input: RejectProposalInput): Promise<ReviewResult> {
  const proposal = await loadProposalAsClient(actor, input.proposalId);
  const [job, clientName] = await Promise.all([loadJobTitle(proposal.job), clientDisplayName(proposal.client)]);
  const message = input.message?.trim() || null;
  const updated = await withTransaction(async (session) => {
    const result = await transitionProposal({
      proposal,
      allowedFrom: ACTIVE_PROPOSAL_STATUSES,
      to: "REJECTED",
      by: actor.id,
      session,
      conflictMessage: "Only proposals still under review can be declined.",
    });
    await notify({
      userId: proposal.freelancer.toHexString(),
      type: "PROPOSAL_REJECTED",
      title: "Update on your proposal",
      body: `${clientName} decided not to go ahead with your proposal for "${job.title}".${message ? `\n\nMessage from the client: ${message}` : ""}`,
      link: `/dashboard/applications/${proposal._id.toHexString()}`,
      data: { jobId: proposal.job.toHexString(), proposalId: proposal._id.toHexString() },
      email: { subject: `Update on your proposal: ${job.title}`, category: "PROPOSALS" },
      session,
    });
    return result;
  });
  return { proposalId: updated._id.toHexString(), jobId: updated.job.toHexString(), status: updated.status };
}

/** The client's private note on a proposal (never shown to the freelancer). */
export async function setClientNote(actor: Actor, input: ClientNoteInput): Promise<{ proposalId: string; jobId: string }> {
  const proposal = await loadProposalAsClient(actor, input.proposalId);
  const note = input.note?.trim() || null;
  const result = await ProposalModel.updateOne(
    { _id: proposal._id, client: proposal.client },
    { $set: { clientNote: note } },
    { runValidators: true },
  );
  if (result.matchedCount !== 1) throw proposalNotFound();
  return { proposalId: proposal._id.toHexString(), jobId: proposal.job.toHexString() };
}

// Cross-domain (§22) -----------------------------------------------------------------------

/**
 * Called by the contracts service (F5) when the client sends a contract offer:
 * SUBMITTED or SHORTLISTED → ACCEPTED and linked to the contract. The
 * freelancer hears about it through the contract offer notification.
 */
export async function acceptProposalForContract(
  actor: Actor,
  proposalId: string,
  contractId: string,
  session: ClientSession | null,
): Promise<void> {
  if (!isObjectIdString(contractId)) throw new ValidationError("The contract id is invalid.");
  const proposal = await loadProposalAsClient(actor, proposalId, session);
  if (!(ACTIVE_PROPOSAL_STATUSES as readonly ProposalStatus[]).includes(proposal.status)) {
    throw new ConflictError(
      proposal.status === "ACCEPTED"
        ? "This proposal already has a contract offer."
        : "Only proposals still under review can be hired.",
    );
  }
  const filter: QueryFilter<ProposalAttrs> = {
    _id: proposal._id,
    client: toObjectId(actor.id),
    status: { $in: [...ACTIVE_PROPOSAL_STATUSES] },
  };
  const updated = await ProposalModel.findOneAndUpdate(
    filter,
    {
      $set: { status: "ACCEPTED", contract: toObjectId(contractId) },
      $push: { statusHistory: { status: "ACCEPTED", at: new Date(), by: toObjectId(actor.id) } },
    },
    { returnDocument: "after", session },
  ).lean<LeanProposal>();
  if (!updated) throw new ConflictError(CHANGED_UNDERNEATH);
}

/**
 * Called by the contracts service (F5) when a contract offer is declined or
 * withdrawn: ACCEPTED → SHORTLISTED and unlinked. A proposal that is no longer
 * ACCEPTED is left as it is, so retries are harmless.
 */
export async function revertAcceptedProposal(proposalId: string, session: ClientSession | null): Promise<void> {
  const proposal = await loadProposal(proposalId, session);
  if (!proposal) throw proposalNotFound();
  if (proposal.status !== "ACCEPTED") return;
  await ProposalModel.updateOne(
    { _id: proposal._id, status: "ACCEPTED" },
    {
      $set: { status: "SHORTLISTED", contract: null },
      $push: { statusHistory: { status: "SHORTLISTED", at: new Date(), by: proposal.client } },
    },
    { session: session ?? undefined },
  );
}

/** What the hire form (F5) needs: the proposal, its job and the freelancer. Only the job's client may read it. */
export async function getProposalForHire(actor: Actor, proposalId: string): Promise<ProposalHireDTO> {
  assertPermission(actor, "proposal.review", "Only the client who posted the job can hire for it.");
  const proposal = await loadProposal(proposalId);
  if (!proposal || proposal.client.toHexString() !== actor.id) throw proposalNotFound();
  const [job, freelancers] = await Promise.all([
    JobModel.findById(proposal.job).select({ slug: 1, title: 1, budgetType: 1, budgetMin: 1, budgetMax: 1, status: 1 }).lean(),
    loadFreelancerSummaries([proposal.freelancer]),
  ]);
  if (!job) throw new NotFoundError("Job not found.");
  const freelancer = freelancers.get(proposal.freelancer.toHexString());
  return {
    proposal: {
      id: proposal._id.toHexString(),
      status: proposal.status,
      coverLetter: proposal.coverLetter,
      bidAmount: proposal.bidAmount,
      bidType: proposal.bidType,
      deliveryDays: proposal.deliveryDays,
    },
    job: {
      id: job._id.toHexString(),
      slug: job.slug,
      title: job.title,
      budgetType: job.budgetType,
      budgetMin: job.budgetMin,
      budgetMax: job.budgetMax,
      status: job.status,
    },
    freelancer: {
      id: proposal.freelancer.toHexString(),
      fullName: freelancer?.fullName ?? "Former member",
      username: freelancer?.username ?? null,
      avatarUrl: freelancer?.avatarUrl ?? null,
      headline: freelancer?.headline ?? null,
    },
    isDemo: Boolean(proposal.isDemo),
  };
}
