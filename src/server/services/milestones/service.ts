import "server-only";
import { Types, type ClientSession } from "mongoose";
import type { ContractStatus, MilestoneStatus } from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import {
  CONTRACT_MILESTONES_MAX,
  type AddMilestoneValues,
  type ApproveMilestoneValues,
  type RecordPaymentValues,
  type RequestChangesValues,
  type SubmitMilestoneValues,
  type UpdateMilestoneValues,
} from "@/lib/validation/milestones";
import { recordAudit } from "@/server/audit";
import type { Actor } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ValidationError } from "@/server/errors";
import { ContractModel } from "@/server/models/contract";
import { MilestoneModel } from "@/server/models/milestone";
import { TransactionModel } from "@/server/models/transaction";
import { notify } from "@/server/notifications";
import {
  CHANGED_UNDERNEATH,
  contractPathFor,
  loadContractForActor,
  loadMilestoneForActor,
  type LeanContract,
  type LeanMilestone,
} from "@/server/services/contracts/shared";
import { attachFileContext, getOwnedFileRefs } from "@/server/storage";

/**
 * Milestones (F5, docs/ARCHITECTURE.md §8 milestones).
 *
 *   PENDING ─start─▶ IN_PROGRESS ─submit─▶ SUBMITTED ─approve─▶ APPROVED
 *      │ cancel (client)                 ▲      │ request changes
 *      ▼                                 └──────┴─▶ CHANGES_REQUESTED ─submit─▶ SUBMITTED
 *   CANCELLED
 *
 * Work changes need an ACTIVE contract, so a dispute freezes them. Each change
 * also writes the contract document conditionally on its status, which makes
 * it conflict with a concurrent dispute, completion or cancellation instead of
 * slipping past it. For fixed-price contracts the contract amount always
 * equals the sum of the milestones that are not cancelled.
 *
 * Payments (off-platform mode): after approval the client records that a
 * milestone was paid outside FORGE (RECORDED_OFF_PLATFORM, with an
 * off-platform record transaction) and the freelancer confirms receipt
 * (CONFIRMED_OFF_PLATFORM). FORGE does not move or hold that money.
 */

export interface MilestoneChangeResult {
  contractId: string;
  milestoneId: string;
}

/** Contract statuses in which an approved milestone's payment can still be recorded or confirmed. */
const PAYMENT_CONTRACT_STATUSES = ["ACTIVE", "COMPLETED", "CANCELLED"] as const satisfies readonly ContractStatus[];

function result(contract: Pick<LeanContract, "_id">, milestoneId: Types.ObjectId | string): MilestoneChangeResult {
  return {
    contractId: contract._id.toHexString(),
    milestoneId: typeof milestoneId === "string" ? milestoneId : milestoneId.toHexString(),
  };
}

function assertActiveContract(contract: LeanContract): void {
  if (contract.status === "ACTIVE") return;
  if (contract.status === "DISPUTED") {
    throw new ConflictError("This contract is in dispute, so milestones can't change until the FORGE team resolves it.");
  }
  if (contract.status === "PENDING_ACCEPTANCE") throw new ConflictError("Milestones can change once the freelancer accepts the offer.");
  throw new ConflictError("This contract is closed, so its milestones can't change.");
}

const MILESTONE_STATE_TEXT: Record<MilestoneStatus, string> = {
  PENDING: "not started",
  IN_PROGRESS: "in progress",
  SUBMITTED: "waiting for review",
  CHANGES_REQUESTED: "waiting for changes",
  APPROVED: "approved",
  CANCELLED: "cancelled",
};

function wrongStatus(milestone: Pick<LeanMilestone, "status">, action: string): ConflictError {
  return new ConflictError(`This milestone is ${MILESTONE_STATE_TEXT[milestone.status]}, so it can't be ${action}.`);
}

/**
 * Writes the contract while it is still ACTIVE (and, for fixed-price
 * contracts, sets its amount to the sum of the open milestones). Run it in
 * the same transaction as the milestone change.
 */
async function touchActiveContract(contract: LeanContract, session: ClientSession | null, recalculate = false): Promise<void> {
  let set: Record<string, unknown> = { status: "ACTIVE" };
  if (recalculate && contract.type === "FIXED") {
    const [totals] = await MilestoneModel.aggregate<{ total: number }>([
      { $match: { contract: contract._id, status: { $ne: "CANCELLED" } } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]).session(session);
    set = { status: "ACTIVE", amount: totals?.total ?? 0 };
  }
  const updated = await ContractModel.findOneAndUpdate({ _id: contract._id, status: "ACTIVE" }, { $set: set }, { session });
  if (!updated) throw new ConflictError(CHANGED_UNDERNEATH);
}

/** Moves a milestone from one of `from` to a new state; a ConflictError when someone changed it first. */
async function transitionMilestone(
  milestone: LeanMilestone,
  from: readonly MilestoneStatus[],
  update: Record<string, unknown>,
  session: ClientSession | null,
): Promise<void> {
  const updated = await MilestoneModel.findOneAndUpdate(
    { _id: milestone._id, status: { $in: [...from] } },
    update,
    { returnDocument: "after", session },
  ).lean<LeanMilestone>();
  if (!updated) throw new ConflictError("This milestone was just changed. Refresh the page and try again.");
}

function milestoneLink(contract: LeanContract, party: "CLIENT" | "FREELANCER"): string {
  return contractPathFor(party, contract._id.toHexString());
}

// Freelancer -------------------------------------------------------------------------------

export async function startMilestone(actor: Actor, milestoneId: string): Promise<MilestoneChangeResult> {
  const { milestone, contract } = await loadMilestoneForActor(actor, milestoneId, {
    as: "FREELANCER",
    forbiddenMessage: "Only the freelancer can start a milestone.",
  });
  assertActiveContract(contract);
  if (milestone.status !== "PENDING") throw wrongStatus(milestone, "started");
  await withTransaction(async (session) => {
    await touchActiveContract(contract, session);
    await transitionMilestone(milestone, ["PENDING"], { $set: { status: "IN_PROGRESS" } }, session);
    await notify({
      userId: contract.client.toHexString(),
      type: "SYSTEM",
      title: "Milestone started",
      body: `${actor.fullName} started "${milestone.title}" on "${contract.title}".`,
      link: milestoneLink(contract, "CLIENT"),
      data: { contractId: contract._id.toHexString(), milestoneId: milestone._id.toHexString() },
      email: false,
      session,
    });
  });
  return result(contract, milestone._id);
}

export async function submitMilestone(actor: Actor, input: SubmitMilestoneValues): Promise<MilestoneChangeResult> {
  const { milestone, contract } = await loadMilestoneForActor(actor, input.milestoneId, {
    as: "FREELANCER",
    forbiddenMessage: "Only the freelancer can submit work.",
  });
  assertActiveContract(contract);
  if (milestone.status !== "IN_PROGRESS" && milestone.status !== "CHANGES_REQUESTED") {
    throw wrongStatus(milestone, "submitted");
  }
  const files = await getOwnedFileRefs(actor, input.fileIds, { purposes: ["DELIVERABLE"], field: "fileIds" });
  const resubmission = milestone.status === "CHANGES_REQUESTED";
  await withTransaction(async (session) => {
    await touchActiveContract(contract, session);
    await transitionMilestone(
      milestone,
      ["IN_PROGRESS", "CHANGES_REQUESTED"],
      {
        $set: {
          status: "SUBMITTED",
          submission: {
            note: input.note,
            links: input.links,
            files: files.map((file) => ({
              file: toObjectId(file.file),
              url: file.url,
              name: file.name,
              size: file.size,
              mimeType: file.mimeType,
            })),
            at: new Date(),
          },
        },
      },
      session,
    );
    const fileIds = files.map((file) => file.file);
    await attachFileContext(actor, fileIds, { type: "CONTRACT", id: contract._id.toHexString() }, session);
    await attachFileContext(actor, fileIds, { type: "MILESTONE", id: milestone._id.toHexString() }, session);
    await notify({
      userId: contract.client.toHexString(),
      type: "MILESTONE_SUBMITTED",
      title: resubmission ? "Milestone resubmitted" : "Milestone submitted",
      body: `${actor.fullName} submitted "${milestone.title}" on "${contract.title}" for your review.`,
      link: milestoneLink(contract, "CLIENT"),
      data: { contractId: contract._id.toHexString(), milestoneId: milestone._id.toHexString() },
      email: { subject: `Ready for review: ${milestone.title}`, category: "CONTRACTS" },
      session,
    });
  });
  return result(contract, milestone._id);
}

// Client: review -----------------------------------------------------------------------------

export async function approveMilestone(actor: Actor, input: ApproveMilestoneValues): Promise<MilestoneChangeResult> {
  const { milestone, contract } = await loadMilestoneForActor(actor, input.milestoneId, {
    as: "CLIENT",
    forbiddenMessage: "Only the client can approve work.",
  });
  assertActiveContract(contract);
  if (milestone.status !== "SUBMITTED") throw wrongStatus(milestone, "approved");
  await withTransaction(async (session) => {
    await touchActiveContract(contract, session);
    await transitionMilestone(
      milestone,
      ["SUBMITTED"],
      { $set: { status: "APPROVED", approval: { at: new Date(), by: toObjectId(actor.id), feedback: input.feedback } } },
      session,
    );
    await notify({
      userId: contract.freelancer.toHexString(),
      type: "MILESTONE_APPROVED",
      title: "Milestone approved",
      body: `${actor.fullName} approved "${milestone.title}" (${formatMoney(milestone.amount)}) on "${contract.title}".`,
      link: milestoneLink(contract, "FREELANCER"),
      data: { contractId: contract._id.toHexString(), milestoneId: milestone._id.toHexString() },
      email: { subject: `Milestone approved: ${milestone.title}`, category: "CONTRACTS" },
      session,
    });
  });
  return result(contract, milestone._id);
}

export async function requestChanges(actor: Actor, input: RequestChangesValues): Promise<MilestoneChangeResult> {
  const { milestone, contract } = await loadMilestoneForActor(actor, input.milestoneId, {
    as: "CLIENT",
    forbiddenMessage: "Only the client can request changes.",
  });
  assertActiveContract(contract);
  if (milestone.status !== "SUBMITTED") throw wrongStatus(milestone, "sent back for changes");
  await withTransaction(async (session) => {
    await touchActiveContract(contract, session);
    await transitionMilestone(
      milestone,
      ["SUBMITTED"],
      {
        $set: { status: "CHANGES_REQUESTED" },
        $push: { revisions: { note: input.note, at: new Date(), by: toObjectId(actor.id) } },
      },
      session,
    );
    await notify({
      userId: contract.freelancer.toHexString(),
      type: "MILESTONE_CHANGES_REQUESTED",
      title: "Changes requested",
      body: `${actor.fullName} asked for changes to "${milestone.title}": ${input.note}`,
      link: milestoneLink(contract, "FREELANCER"),
      data: { contractId: contract._id.toHexString(), milestoneId: milestone._id.toHexString() },
      email: { subject: `Changes requested: ${milestone.title}`, category: "CONTRACTS" },
      session,
    });
  });
  return result(contract, milestone._id);
}

// Client: plan -------------------------------------------------------------------------------

export async function addMilestone(actor: Actor, input: AddMilestoneValues): Promise<MilestoneChangeResult> {
  const { contract } = await loadContractForActor(actor, input.contractId, {
    as: "CLIENT",
    forbiddenMessage: "Only the client can add milestones.",
  });
  assertActiveContract(contract);
  const milestoneId = new Types.ObjectId();
  await withTransaction(async (session) => {
    const existing = await MilestoneModel.find({ contract: contract._id })
      .select({ order: 1, status: 1 })
      .session(session)
      .lean<Pick<LeanMilestone, "_id" | "order" | "status">[]>();
    if (existing.filter((milestone) => milestone.status !== "CANCELLED").length >= CONTRACT_MILESTONES_MAX) {
      throw new ValidationError(undefined, { root: [`A contract can have at most ${CONTRACT_MILESTONES_MAX} milestones.`] });
    }
    const order = existing.reduce((max, milestone) => Math.max(max, milestone.order), -1) + 1;
    await MilestoneModel.create(
      [
        {
          _id: milestoneId,
          contract: contract._id,
          order,
          title: input.title,
          description: input.description,
          amount: input.amount,
          dueDate: input.dueDate,
          status: "PENDING",
          payment: { status: "UNPAID" },
          isDemo: Boolean(contract.isDemo),
        },
      ],
      { session: session ?? undefined },
    );
    await touchActiveContract(contract, session, true);
    await notify({
      userId: contract.freelancer.toHexString(),
      type: "SYSTEM",
      title: "Milestone added",
      body: `${actor.fullName} added "${input.title}" (${formatMoney(input.amount)}) to "${contract.title}".`,
      link: milestoneLink(contract, "FREELANCER"),
      data: { contractId: contract._id.toHexString(), milestoneId: milestoneId.toHexString() },
      email: false,
      session,
    });
  });
  return result(contract, milestoneId);
}

export async function updateMilestone(actor: Actor, input: UpdateMilestoneValues): Promise<MilestoneChangeResult> {
  const { milestone, contract } = await loadMilestoneForActor(actor, input.milestoneId, {
    as: "CLIENT",
    forbiddenMessage: "Only the client can change milestones.",
  });
  assertActiveContract(contract);
  if (milestone.status !== "PENDING") throw wrongStatus(milestone, "edited");
  await withTransaction(async (session) => {
    await transitionMilestone(
      milestone,
      ["PENDING"],
      { $set: { title: input.title, description: input.description, amount: input.amount, dueDate: input.dueDate } },
      session,
    );
    await touchActiveContract(contract, session, true);
    await notify({
      userId: contract.freelancer.toHexString(),
      type: "SYSTEM",
      title: "Milestone updated",
      body: `${actor.fullName} updated "${input.title}" (${formatMoney(input.amount)}) on "${contract.title}".`,
      link: milestoneLink(contract, "FREELANCER"),
      data: { contractId: contract._id.toHexString(), milestoneId: milestone._id.toHexString() },
      email: false,
      session,
    });
  });
  return result(contract, milestone._id);
}

export async function cancelMilestone(actor: Actor, milestoneId: string): Promise<MilestoneChangeResult> {
  const { milestone, contract } = await loadMilestoneForActor(actor, milestoneId, {
    as: "CLIENT",
    forbiddenMessage: "Only the client can cancel milestones.",
  });
  assertActiveContract(contract);
  if (milestone.status !== "PENDING") throw wrongStatus(milestone, "cancelled");
  await withTransaction(async (session) => {
    await transitionMilestone(milestone, ["PENDING"], { $set: { status: "CANCELLED" } }, session);
    const remaining = await MilestoneModel.countDocuments({ contract: contract._id, status: { $ne: "CANCELLED" } }).session(session);
    if (remaining === 0) {
      throw new ConflictError("A contract needs at least one milestone. Add another one first, or cancel the contract.");
    }
    await touchActiveContract(contract, session, true);
    await notify({
      userId: contract.freelancer.toHexString(),
      type: "SYSTEM",
      title: "Milestone cancelled",
      body: `${actor.fullName} cancelled "${milestone.title}" on "${contract.title}".`,
      link: milestoneLink(contract, "FREELANCER"),
      data: { contractId: contract._id.toHexString(), milestoneId: milestone._id.toHexString() },
      email: false,
      session,
    });
  });
  return result(contract, milestone._id);
}

// Off-platform payments ------------------------------------------------------------------------

function assertPaymentContract(contract: LeanContract): void {
  if (contract.paymentMode !== "OFF_PLATFORM") {
    throw new ConflictError("Milestones on this contract are paid through FORGE with Razorpay, not recorded by hand.");
  }
  if (!(PAYMENT_CONTRACT_STATUSES as readonly ContractStatus[]).includes(contract.status)) {
    throw new ConflictError(
      contract.status === "DISPUTED"
        ? "This contract is in dispute, so payments can't be recorded until the FORGE team resolves it."
        : "Payments can be recorded once the contract is active.",
    );
  }
}

/** Writes the contract while it is in the status the caller saw (serialises with disputes and closures). */
async function touchContractInStatus(contract: LeanContract, session: ClientSession | null): Promise<void> {
  const updated = await ContractModel.findOneAndUpdate(
    { _id: contract._id, status: contract.status },
    { $set: { status: contract.status } },
    { session },
  );
  if (!updated) throw new ConflictError(CHANGED_UNDERNEATH);
}

/**
 * The client records that an approved milestone was paid outside FORGE (bank
 * transfer, UPI, ...), with an optional reference. FORGE keeps the record;
 * it does not process or verify the payment.
 */
export async function recordOffPlatformPayment(actor: Actor, input: RecordPaymentValues): Promise<MilestoneChangeResult> {
  const { milestone, contract } = await loadMilestoneForActor(actor, input.milestoneId, {
    as: "CLIENT",
    forbiddenMessage: "Only the client can record a payment.",
  });
  assertPaymentContract(contract);
  if (milestone.status !== "APPROVED") throw new ConflictError("Approve the milestone before recording its payment.");
  if (milestone.payment.status !== "UNPAID") throw new ConflictError("A payment is already recorded for this milestone.");
  const transactionId = new Types.ObjectId();
  const now = new Date();
  await withTransaction(async (session) => {
    await touchContractInStatus(contract, session);
    const updated = await MilestoneModel.findOneAndUpdate(
      { _id: milestone._id, status: "APPROVED", "payment.status": "UNPAID" },
      {
        $set: {
          "payment.status": "RECORDED_OFF_PLATFORM",
          "payment.transaction": transactionId,
          "payment.recordedAt": now,
          "payment.reference": input.reference,
        },
      },
      { returnDocument: "after", session },
    ).lean<LeanMilestone>();
    if (!updated) throw new ConflictError("A payment is already recorded for this milestone.");
    await TransactionModel.create(
      [
        {
          _id: transactionId,
          user: contract.client,
          counterparty: contract.freelancer,
          kind: "MILESTONE_OFF_PLATFORM_RECORD",
          amount: milestone.amount,
          currency: "INR",
          status: "RECORDED",
          provider: "OFF_PLATFORM",
          environment: "NONE",
          refs: { contract: contract._id, milestone: milestone._id },
          notes: input.reference,
          isDemo: Boolean(contract.isDemo),
        },
      ],
      { session: session ?? undefined },
    );
    await notify({
      userId: contract.freelancer.toHexString(),
      type: "PAYMENT_RECORDED",
      title: "Payment recorded as paid outside FORGE",
      body: `${actor.fullName} recorded "${milestone.title}" (${formatMoney(milestone.amount)}) as paid outside FORGE${input.reference ? ` (reference ${input.reference})` : ""}. Confirm once the money reaches you.`,
      link: milestoneLink(contract, "FREELANCER"),
      data: { contractId: contract._id.toHexString(), milestoneId: milestone._id.toHexString() },
      email: { subject: `Payment recorded: ${milestone.title}`, category: "CONTRACTS" },
      session,
    });
    await recordAudit({
      actor,
      action: "milestone.payment_recorded",
      targetType: "milestone",
      targetId: milestone._id.toHexString(),
      targetUserId: contract.freelancer.toHexString(),
      metadata: { contractId: contract._id.toHexString(), amount: milestone.amount, transactionId: transactionId.toHexString() },
      session,
    });
  });
  return result(contract, milestone._id);
}

/** The freelancer confirms that a payment recorded outside FORGE reached them. */
export async function confirmPaymentReceived(actor: Actor, milestoneId: string): Promise<MilestoneChangeResult> {
  const { milestone, contract } = await loadMilestoneForActor(actor, milestoneId, {
    as: "FREELANCER",
    forbiddenMessage: "Only the freelancer can confirm a payment.",
  });
  assertPaymentContract(contract);
  if (milestone.payment.status !== "RECORDED_OFF_PLATFORM") {
    throw new ConflictError(
      milestone.payment.status === "CONFIRMED_OFF_PLATFORM"
        ? "You have already confirmed this payment."
        : "The client has not recorded a payment for this milestone yet.",
    );
  }
  await withTransaction(async (session) => {
    await touchContractInStatus(contract, session);
    const updated = await MilestoneModel.findOneAndUpdate(
      { _id: milestone._id, "payment.status": "RECORDED_OFF_PLATFORM" },
      { $set: { "payment.status": "CONFIRMED_OFF_PLATFORM", "payment.confirmedAt": new Date() } },
      { returnDocument: "after", session },
    ).lean<LeanMilestone>();
    if (!updated) throw new ConflictError("This payment was just changed. Refresh the page and try again.");
    await notify({
      userId: contract.client.toHexString(),
      type: "PAYMENT_CONFIRMED",
      title: "Payment receipt confirmed",
      body: `${actor.fullName} confirmed receiving the payment for "${milestone.title}" (${formatMoney(milestone.amount)}), paid outside FORGE.`,
      link: milestoneLink(contract, "CLIENT"),
      data: { contractId: contract._id.toHexString(), milestoneId: milestone._id.toHexString() },
      email: false,
      session,
    });
    await recordAudit({
      actor,
      action: "milestone.payment_confirmed",
      targetType: "milestone",
      targetId: milestone._id.toHexString(),
      targetUserId: contract.client.toHexString(),
      metadata: { contractId: contract._id.toHexString(), amount: milestone.amount },
      session,
    });
  });
  return result(contract, milestone._id);
}
