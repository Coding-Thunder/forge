import "server-only";
import { Types, type ClientSession } from "mongoose";
import type { ContractStatus, ProposalStatus } from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import {
  contractTitleFromJob,
  milestoneTotal,
  type CancelContractValues,
  type CreateContractInput,
  type DeclineOfferValues,
  type WithdrawOfferValues,
} from "@/lib/validation/contracts";
import { CONTRACT_MILESTONES_MAX } from "@/lib/validation/milestones";
import { recordAudit } from "@/server/audit";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { DisputeModel } from "@/server/models/dispute";
import { JobModel } from "@/server/models/job";
import { MilestoneModel } from "@/server/models/milestone";
import { ProposalModel } from "@/server/models/proposal";
import { UserModel } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { assertNotSampleAccount, assertSameDataRealm } from "@/server/security/demo-guard";
import { publicListingsChanged, recordHire } from "@/server/services/jobs/service";
import { acceptProposalForContract, revertAcceptedProposal } from "@/server/services/proposals/service";
import { getPlatformSettings } from "@/server/services/settings";
import { cancelOpenMilestones, markContractCancelled, markContractCompleted } from "./lifecycle";
import {
  assertCanParticipate,
  contractPathFor,
  loadContractForActor,
  milestoneNotFound,
  postContractUpdate,
  statusEntry,
  type LeanContract,
  type LeanMilestone,
} from "./shared";

/**
 * Contracts (F5, docs/ARCHITECTURE.md §8 contracts, §22).
 *
 *   PENDING_ACCEPTANCE ──acceptOffer──▶ ACTIVE ──completeContract──▶ COMPLETED (reviews open)
 *        │ declineOffer ▶ DECLINED      │ cancelContract ▶ CANCELLED
 *        │ withdrawOffer ▶ CANCELLED    │ openDispute ▶ DISPUTED ──resolveDispute──▶ ACTIVE | COMPLETED | CANCELLED
 *
 * Every change is a conditional update on the status the actor saw (losing a
 * race raises a ConflictError), runs in one transaction with its
 * notifications, and posts a system message to the contract's conversation
 * afterwards. FORGE never holds money: off-platform payments are records the
 * two parties keep, and Razorpay payments (when enabled) are F7's.
 */

export { resolveDispute } from "@/server/services/disputes/service";

const HIRABLE_PROPOSAL_STATUSES: readonly ProposalStatus[] = ["SUBMITTED", "SHORTLISTED"];

function amountText(contract: Pick<LeanContract, "type" | "amount">): string {
  return contract.type === "HOURLY" ? `${formatMoney(contract.amount)} an hour` : formatMoney(contract.amount);
}

function statusConflict(status: ContractStatus): ConflictError {
  switch (status) {
    case "PENDING_ACCEPTANCE":
      return new ConflictError("This contract has not been accepted yet.");
    case "DISPUTED":
      return new ConflictError("This contract is in dispute. The FORGE team will review it before anything else changes.");
    case "COMPLETED":
      return new ConflictError("This contract is already completed.");
    case "CANCELLED":
      return new ConflictError("This contract was cancelled.");
    case "DECLINED":
      return new ConflictError("This offer was declined.");
    case "ACTIVE":
      return new ConflictError("This contract is already active.");
  }
}

function assertMilestoneDrafts(input: CreateContractInput): void {
  const fieldErrors: Record<string, string[]> = {};
  if (input.milestones.length === 0) fieldErrors.milestones = ["Add at least one milestone."];
  if (input.milestones.length > CONTRACT_MILESTONES_MAX) {
    fieldErrors.milestones = [`Add at most ${CONTRACT_MILESTONES_MAX} milestones.`];
  }
  if (input.milestones.some((milestone) => !Number.isInteger(milestone.amount) || milestone.amount <= 0)) {
    fieldErrors.milestones = ["Every milestone needs an amount."];
  }
  if (!Number.isInteger(input.amount) || input.amount <= 0) fieldErrors.amount = ["Enter the contract amount."];
  if (input.type === "FIXED" && !fieldErrors.milestones && milestoneTotal(input.milestones) !== input.amount) {
    fieldErrors.milestones = [
      `The milestones add up to ${formatMoney(milestoneTotal(input.milestones))}. For a fixed-price contract they must add up to the contract amount, ${formatMoney(input.amount)}.`,
    ];
  }
  if (Object.keys(fieldErrors).length > 0) throw new ValidationError(undefined, fieldErrors);
}

// Offers ---------------------------------------------------------------------------------

/**
 * The client turns a proposal into a contract offer (PENDING_ACCEPTANCE) with
 * its milestones; the proposal becomes ACCEPTED and the freelancer is told.
 * A sample account keeps the job's title (review cards on profile pages show
 * it, §17).
 */
export async function createContractFromProposal(actor: Actor, input: CreateContractInput): Promise<{ contractId: string }> {
  assertCanParticipate(actor);
  if (actor.role !== "CLIENT") throw new ForbiddenError("Only the client who posted the job can send a contract offer.");
  if (!isObjectIdString(input.proposalId)) throw new NotFoundError("Proposal not found.");
  await connectDB();
  const proposal = await ProposalModel.findById(toObjectId(input.proposalId)).lean();
  if (!proposal || proposal.client.toHexString() !== actor.id) throw new NotFoundError("Proposal not found.");
  assertSameDataRealm(actor, proposal);
  if (!HIRABLE_PROPOSAL_STATUSES.includes(proposal.status)) {
    throw new ConflictError(
      proposal.status === "ACCEPTED"
        ? "This proposal already has a contract offer."
        : "Only proposals that are still under review can be hired.",
    );
  }
  const [job, freelancer] = await Promise.all([
    JobModel.findById(proposal.job).select({ title: 1, budgetType: 1, moderation: 1, deletedAt: 1, status: 1 }).lean(),
    UserModel.findById(proposal.freelancer).select({ fullName: 1, status: 1, deletedAt: 1 }).lean(),
  ]);
  if (!job || job.deletedAt) throw new NotFoundError("Job not found.");
  if (job.moderation?.status === "REMOVED") throw new ConflictError("This job was removed by the FORGE team, so it can't be hired for.");
  if (input.title.trim() !== contractTitleFromJob(job.title)) assertNotSampleAccount(actor, "contractTitle");
  if (!freelancer || freelancer.deletedAt || freelancer.status !== "ACTIVE") {
    throw new ConflictError("This freelancer's account is not active, so they can't receive a contract offer.");
  }
  if (input.type !== job.budgetType) {
    throw new ValidationError(undefined, {
      type: [job.budgetType === "HOURLY" ? "This job is hourly, so the contract is hourly too." : "This job is fixed price, so the contract is fixed price too."],
    });
  }
  assertMilestoneDrafts(input);

  const settings = await getPlatformSettings();
  const contractId = new Types.ObjectId();
  const now = new Date();
  const isDemo = Boolean(proposal.isDemo);
  const contractDoc = {
    _id: contractId,
    job: job._id,
    proposal: proposal._id,
    client: proposal.client,
    freelancer: proposal.freelancer,
    title: input.title,
    terms: input.terms,
    type: input.type,
    amount: input.amount,
    currency: "INR" as const,
    paymentMode: settings.features.milestonePaymentsMode,
    startDate: input.startDate,
    deadline: input.deadline ?? null,
    status: "PENDING_ACCEPTANCE" as const,
    statusHistory: [statusEntry("PENDING_ACCEPTANCE", actor.id, null, now)],
    isDemo,
  };
  const milestoneDocs = input.milestones.map((milestone, index) => ({
    contract: contractId,
    order: index,
    title: milestone.title,
    description: milestone.description ?? null,
    amount: milestone.amount,
    dueDate: milestone.dueDate ?? null,
    status: "PENDING" as const,
    payment: { status: "UNPAID" as const },
    isDemo,
  }));

  await withTransaction(async (session) => {
    // The proposal moves first: it is the guard against two offers for one proposal.
    await acceptProposalForContract(actor, proposal._id.toHexString(), contractId.toHexString(), session);
    try {
      await ContractModel.create([contractDoc], { session: session ?? undefined });
      await MilestoneModel.insertMany(milestoneDocs, { session: session ?? undefined });
    } catch (error) {
      if (!session) {
        // Without a transaction, undo what was written so the client can retry.
        await MilestoneModel.deleteMany({ contract: contractId });
        await ContractModel.deleteOne({ _id: contractId });
        await revertAcceptedProposal(proposal._id.toHexString(), null);
      }
      throw error;
    }
    await notify({
      userId: proposal.freelancer.toHexString(),
      type: "CONTRACT_OFFERED",
      title: "New contract offer",
      body: `${actor.fullName} sent you a contract offer for "${input.title}" (${amountText(input)}). Review the terms, then accept or decline it.`,
      link: contractPathFor("FREELANCER", contractId.toHexString()),
      data: { contractId: contractId.toHexString(), proposalId: proposal._id.toHexString() },
      email: { subject: `Contract offer: ${input.title}`, category: "CONTRACTS" },
      session,
    });
  });

  await postContractUpdate(
    { _id: contractId, client: proposal.client, freelancer: proposal.freelancer, job: job._id, proposal: proposal._id, isDemo },
    `${actor.fullName} sent a contract offer: "${input.title}" (${amountText(input)}). ${freelancer.fullName} can accept or decline it.`,
  );
  return { contractId: contractId.toHexString() };
}

export interface ContractChangeResult {
  contractId: string;
  jobId: string;
  proposalId: string;
}

function changeResult(contract: Pick<LeanContract, "_id" | "job" | "proposal">): ContractChangeResult {
  return { contractId: contract._id.toHexString(), jobId: contract.job.toHexString(), proposalId: contract.proposal.toHexString() };
}

/** The freelancer accepts the offer: the contract becomes ACTIVE and counts as a hire. */
export async function acceptOffer(actor: Actor, contractId: string): Promise<ContractChangeResult> {
  const { contract } = await loadContractForActor(actor, contractId, {
    as: "FREELANCER",
    forbiddenMessage: "Only the freelancer can accept this offer.",
  });
  if (contract.status !== "PENDING_ACCEPTANCE") throw new ConflictError("This offer is no longer open.");
  const now = new Date();
  await withTransaction(async (session) => {
    const updated = await ContractModel.findOneAndUpdate(
      { _id: contract._id, freelancer: toObjectId(actor.id), status: "PENDING_ACCEPTANCE" },
      { $set: { status: "ACTIVE", acceptedAt: now }, $push: { statusHistory: statusEntry("ACTIVE", actor.id, null, now) } },
      { returnDocument: "after", session },
    ).lean<LeanContract>();
    if (!updated) throw new ConflictError("This offer is no longer open.");
    await recordHire(contract.job.toHexString(), session);
    await ClientProfileModel.updateOne({ user: contract.client }, { $inc: { hires: 1 } }, { session: session ?? undefined });
    await notify({
      userId: contract.client.toHexString(),
      type: "CONTRACT_ACCEPTED",
      title: "Contract accepted",
      body: `${actor.fullName} accepted "${contract.title}". The contract is active and work can start.`,
      link: contractPathFor("CLIENT", contract._id.toHexString()),
      data: { contractId: contract._id.toHexString() },
      email: { subject: `Contract accepted: ${contract.title}`, category: "CONTRACTS" },
      session,
    });
  });
  // The hire may have filled the job (recordHire): public counts read OPEN jobs.
  publicListingsChanged();
  await postContractUpdate(contract, `${actor.fullName} accepted the contract. It is now active.`);
  return changeResult(contract);
}

/** Ends an open offer (declined by the freelancer or withdrawn by the client) and gives the proposal back. */
async function closeOffer(
  contract: LeanContract,
  options: {
    to: "DECLINED" | "CANCELLED";
    actor: Actor;
    reason: string;
    session: ClientSession | null;
  },
): Promise<void> {
  const { actor, reason, session } = options;
  const now = new Date();
  const set =
    options.to === "CANCELLED"
      ? { status: "CANCELLED" as const, cancellation: { by: toObjectId(actor.id), reason, at: now } }
      : { status: "DECLINED" as const };
  const updated = await ContractModel.findOneAndUpdate(
    { _id: contract._id, status: "PENDING_ACCEPTANCE" },
    { $set: set, $push: { statusHistory: statusEntry(options.to, actor.id, reason, now) } },
    { returnDocument: "after", session },
  ).lean<LeanContract>();
  if (!updated) throw new ConflictError("This offer is no longer open.");
  await cancelOpenMilestones(contract._id, session);
  await revertAcceptedProposal(contract.proposal.toHexString(), session);
}

export async function declineOffer(actor: Actor, input: DeclineOfferValues): Promise<ContractChangeResult> {
  const { contract } = await loadContractForActor(actor, input.contractId, {
    as: "FREELANCER",
    forbiddenMessage: "Only the freelancer can decline this offer.",
  });
  if (contract.status !== "PENDING_ACCEPTANCE") throw new ConflictError("This offer is no longer open.");
  await withTransaction(async (session) => {
    await closeOffer(contract, { to: "DECLINED", actor, reason: input.reason, session });
    await notify({
      userId: contract.client.toHexString(),
      type: "CONTRACT_DECLINED",
      title: "Contract offer declined",
      body: `${actor.fullName} declined "${contract.title}": ${input.reason}`,
      link: contractPathFor("CLIENT", contract._id.toHexString()),
      data: { contractId: contract._id.toHexString() },
      email: { subject: `Offer declined: ${contract.title}`, category: "CONTRACTS" },
      session,
    });
  });
  await postContractUpdate(contract, `${actor.fullName} declined the contract offer.`);
  return changeResult(contract);
}

export async function withdrawOffer(actor: Actor, input: WithdrawOfferValues): Promise<ContractChangeResult> {
  const { contract } = await loadContractForActor(actor, input.contractId, {
    as: "CLIENT",
    forbiddenMessage: "Only the client can withdraw this offer.",
  });
  if (contract.status !== "PENDING_ACCEPTANCE") {
    throw new ConflictError("This offer is no longer open. Accepted contracts can be cancelled instead.");
  }
  await withTransaction(async (session) => {
    await closeOffer(contract, { to: "CANCELLED", actor, reason: input.reason, session });
    await notify({
      userId: contract.freelancer.toHexString(),
      type: "CONTRACT_CANCELLED",
      title: "Contract offer withdrawn",
      body: `${actor.fullName} withdrew the offer for "${contract.title}": ${input.reason}`,
      link: contractPathFor("FREELANCER", contract._id.toHexString()),
      data: { contractId: contract._id.toHexString() },
      email: { subject: `Offer withdrawn: ${contract.title}`, category: "CONTRACTS" },
      session,
    });
  });
  await postContractUpdate(contract, `${actor.fullName} withdrew the contract offer.`);
  return changeResult(contract);
}

// Completion and cancellation ------------------------------------------------------------

/**
 * The client completes an ACTIVE contract once every milestone is approved or
 * cancelled (and at least one was approved). Reviews open for both parties.
 */
export async function completeContract(actor: Actor, contractId: string): Promise<ContractChangeResult> {
  const { contract } = await loadContractForActor(actor, contractId, {
    as: "CLIENT",
    forbiddenMessage: "Only the client can mark the contract as completed.",
  });
  if (contract.status !== "ACTIVE") throw statusConflict(contract.status);
  await withTransaction(async (session) => {
    const milestones = await MilestoneModel.find({ contract: contract._id })
      .select({ status: 1 })
      .session(session)
      .lean<Pick<LeanMilestone, "_id" | "status">[]>();
    const open = milestones.filter((milestone) => milestone.status !== "APPROVED" && milestone.status !== "CANCELLED");
    if (open.length > 0) {
      throw new ConflictError("Approve or cancel every milestone before completing the contract.");
    }
    if (!milestones.some((milestone) => milestone.status === "APPROVED")) {
      throw new ConflictError("Approve at least one milestone before completing the contract. To end it without any approved work, cancel it.");
    }
    await markContractCompleted(contract, { from: "ACTIVE", by: actor.id, session });
    await notify({
      userId: contract.freelancer.toHexString(),
      type: "CONTRACT_COMPLETED",
      title: "Contract completed",
      body: `${actor.fullName} marked "${contract.title}" as completed. You can now review each other.`,
      link: contractPathFor("FREELANCER", contract._id.toHexString()),
      data: { contractId: contract._id.toHexString() },
      email: { subject: `Contract completed: ${contract.title}`, category: "CONTRACTS" },
      session,
    });
    await notify({
      userId: actor.id,
      type: "CONTRACT_COMPLETED",
      title: "Contract completed",
      body: `"${contract.title}" is completed. Leave a review for the freelancer while it is fresh.`,
      link: contractPathFor("CLIENT", contract._id.toHexString()),
      data: { contractId: contract._id.toHexString() },
      email: false,
      session,
    });
  });
  await postContractUpdate(contract, `${actor.fullName} marked the contract as completed. Both of you can now leave a review.`);
  return changeResult(contract);
}

/**
 * Either party cancels an ACTIVE contract with a reason. Open milestones are
 * cancelled; approved ones keep their payment status. Not possible while a
 * dispute is open.
 */
export async function cancelContract(actor: Actor, input: CancelContractValues): Promise<ContractChangeResult> {
  const { contract, party } = await loadContractForActor(actor, input.contractId);
  if (contract.status !== "ACTIVE") {
    throw contract.status === "PENDING_ACCEPTANCE"
      ? new ConflictError(party === "CLIENT" ? "Withdraw the offer instead." : "Decline the offer instead.")
      : statusConflict(contract.status);
  }
  const openDispute = await DisputeModel.exists({ contract: contract._id, status: { $in: ["OPEN", "UNDER_REVIEW"] } });
  if (openDispute) throw statusConflict("DISPUTED");
  const other = party === "CLIENT" ? contract.freelancer : contract.client;
  await withTransaction(async (session) => {
    await markContractCancelled(contract, { from: "ACTIVE", by: actor.id, reason: input.reason, session });
    await notify({
      userId: other.toHexString(),
      type: "CONTRACT_CANCELLED",
      title: "Contract cancelled",
      body: `${actor.fullName} cancelled "${contract.title}": ${input.reason}`,
      link: contractPathFor(party === "CLIENT" ? "FREELANCER" : "CLIENT", contract._id.toHexString()),
      data: { contractId: contract._id.toHexString() },
      email: { subject: `Contract cancelled: ${contract.title}`, category: "CONTRACTS" },
      session,
    });
    await recordAudit({
      actor,
      action: "contract.cancelled",
      targetType: "contract",
      targetId: contract._id.toHexString(),
      targetUserId: other.toHexString(),
      metadata: { by: party, reason: input.reason },
      session,
    });
  });
  await postContractUpdate(contract, `${actor.fullName} cancelled the contract.`);
  return changeResult(contract);
}

// Razorpay payments (F7) --------------------------------------------------------------------

/**
 * Called by F7 inside its fulfilment transaction after a milestone payment is
 * captured: UNPAID or PENDING → PAID_ON_PLATFORM with the transaction.
 * Idempotent: a repeat with the same transaction changes nothing. A milestone
 * already settled another way is left as it is and logged for the team (the
 * captured payment can then be refunded). F7 sends the notifications.
 */
export async function markMilestonePaidOnPlatform(
  milestoneId: string,
  transactionId: string,
  session: ClientSession | null,
): Promise<void> {
  if (!isObjectIdString(milestoneId)) throw milestoneNotFound();
  if (!isObjectIdString(transactionId)) throw new ValidationError("The transaction id is invalid.");
  await connectDB();
  const id = toObjectId(milestoneId);
  const transaction = toObjectId(transactionId);
  const updated = await MilestoneModel.findOneAndUpdate(
    { _id: id, "payment.status": { $in: ["UNPAID", "PENDING"] } },
    { $set: { "payment.status": "PAID_ON_PLATFORM", "payment.transaction": transaction, "payment.recordedAt": new Date() } },
    { returnDocument: "after", session },
  ).lean<LeanMilestone>();
  if (updated) return;
  const current = await MilestoneModel.findById(id).select({ payment: 1 }).session(session).lean<Pick<LeanMilestone, "_id" | "payment">>();
  if (!current) throw milestoneNotFound();
  if (current.payment.status === "PAID_ON_PLATFORM" && current.payment.transaction?.equals(transaction)) return;
  logger.warn("milestones.paid_on_platform_conflict", {
    milestoneId,
    transactionId,
    paymentStatus: current.payment.status,
    existingTransactionId: current.payment.transaction?.toHexString() ?? null,
  });
}

/**
 * Called by F7 inside its refund transaction once a milestone payment has been
 * refunded in full: PAID_ON_PLATFORM with that transaction → UNPAID, so the
 * approved milestone shows as unpaid again and can be paid once more.
 * Idempotent; a milestone settled by another transaction is left as it is.
 * Returns whether the milestone changed.
 */
export async function markMilestonePaymentRefunded(
  milestoneId: string,
  transactionId: string,
  session: ClientSession | null,
): Promise<boolean> {
  if (!isObjectIdString(milestoneId) || !isObjectIdString(transactionId)) return false;
  await connectDB();
  const updated = await MilestoneModel.updateOne(
    { _id: toObjectId(milestoneId), "payment.status": "PAID_ON_PLATFORM", "payment.transaction": toObjectId(transactionId) },
    { $set: { "payment.status": "UNPAID", "payment.transaction": null, "payment.recordedAt": null } },
    { session: session ?? undefined },
  );
  if (updated.modifiedCount === 0) {
    logger.info("milestones.refund_not_applied", { milestoneId, transactionId });
    return false;
  }
  return true;
}
