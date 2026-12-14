import "server-only";
import { Types, type ClientSession } from "mongoose";
import { DISPUTE_OUTCOME_LABELS, type DisputeOutcome, type DisputeStatus } from "@/lib/domain/enums";
import { DISPUTE_EVIDENCE_MAX, type AddDisputeEvidenceValues, type OpenDisputeValues } from "@/lib/validation/disputes";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { ContractModel } from "@/server/models/contract";
import { DisputeModel, type DisputeAttrs } from "@/server/models/dispute";
import { MilestoneModel } from "@/server/models/milestone";
import { notify } from "@/server/notifications";
import { assertSameDataRealm } from "@/server/security/demo-guard";
import { markContractCancelled, markContractCompleted } from "@/server/services/contracts/lifecycle";
import {
  CHANGED_UNDERNEATH,
  contractPathFor,
  loadContractForActor,
  postContractUpdate,
  statusEntry,
  type LeanContract,
} from "@/server/services/contracts/shared";
import { attachFileContext, getOwnedFileRefs, type FileRefDTO } from "@/server/storage";

/**
 * Disputes (F5, docs/ARCHITECTURE.md §8 disputes).
 *
 * A party of an ACTIVE contract opens a dispute (one open dispute per
 * contract): the contract becomes DISPUTED, which freezes milestone work and
 * payment records, cancellation and completion. Both parties can add
 * evidence while it is OPEN or UNDER_REVIEW. The FORGE team (admin.disputes.manage,
 * F8's pages) moves it under review, keeps internal notes and resolves it:
 * resume the contract (ACTIVE), complete it (reviews open) or cancel it.
 * Admin actions are audited. FORGE does not hold or release money in a
 * dispute; the outcome only decides the contract's state.
 */

type LeanDispute = LeanDocument<DisputeAttrs>;

export const OPEN_DISPUTE_STATUSES = ["OPEN", "UNDER_REVIEW"] as const satisfies readonly DisputeStatus[];
const DISPUTE_NOT_FOUND = "Dispute not found.";

function disputeNotFound(): NotFoundError {
  return new NotFoundError(DISPUTE_NOT_FOUND);
}

function isOpen(status: DisputeStatus): boolean {
  return (OPEN_DISPUTE_STATUSES as readonly DisputeStatus[]).includes(status);
}

function toFileRefAttrs(files: readonly FileRefDTO[]) {
  return files.map((file) => ({
    file: toObjectId(file.file),
    url: file.url,
    name: file.name,
    size: file.size,
    mimeType: file.mimeType,
  }));
}

async function loadDispute(disputeId: string): Promise<LeanDispute> {
  if (!isObjectIdString(disputeId)) throw disputeNotFound();
  await connectDB();
  const dispute = await DisputeModel.findById(toObjectId(disputeId)).lean<LeanDispute>();
  if (!dispute) throw disputeNotFound();
  return dispute;
}

async function loadDisputeContract(dispute: LeanDispute): Promise<LeanContract> {
  const contract = await ContractModel.findById(dispute.contract).lean<LeanContract>();
  if (!contract) throw disputeNotFound();
  return contract;
}

/** The dispute's contract for one of its parties (anyone else gets "dispute not found"). */
async function loadDisputeContractForParty(actor: Actor, dispute: LeanDispute) {
  try {
    return await loadContractForActor(actor, dispute.contract.toHexString());
  } catch (error) {
    if (error instanceof NotFoundError) throw disputeNotFound();
    throw error;
  }
}

function assertDisputeAdmin(actor: Actor): void {
  if (!can(actor.role, "admin.disputes.manage")) throw new ForbiddenError("Only the FORGE team can manage disputes.");
}

export interface DisputeChangeResult {
  disputeId: string;
  contractId: string;
}

// Parties ------------------------------------------------------------------------------------

export async function openDispute(actor: Actor, input: OpenDisputeValues): Promise<DisputeChangeResult> {
  if (!can(actor.role, "dispute.create")) throw new ForbiddenError("Only the parties of a contract can open a dispute.");
  const { contract, party } = await loadContractForActor(actor, input.contractId);
  if (contract.status === "DISPUTED") throw new ConflictError("A dispute is already open for this contract.");
  if (contract.status !== "ACTIVE") throw new ConflictError("Disputes can be opened only on active contracts.");
  if (input.milestoneId) {
    const milestone = await MilestoneModel.exists({ _id: toObjectId(input.milestoneId), contract: contract._id });
    if (!milestone) throw new ValidationError(undefined, { milestoneId: ["Choose one of this contract's milestones."] });
  }
  const evidence = await getOwnedFileRefs(actor, input.evidence, { purposes: ["DISPUTE_EVIDENCE"], field: "evidence" });
  const existing = await DisputeModel.exists({ contract: contract._id, status: { $in: [...OPEN_DISPUTE_STATUSES] } });
  if (existing) throw new ConflictError("A dispute is already open for this contract.");

  const against = party === "CLIENT" ? contract.freelancer : contract.client;
  const disputeId = new Types.ObjectId();
  await withTransaction(async (session) => {
    // The contract moves first: only one dispute can win the ACTIVE → DISPUTED change.
    const updated = await ContractModel.findOneAndUpdate(
      { _id: contract._id, status: "ACTIVE" },
      { $set: { status: "DISPUTED" }, $push: { statusHistory: statusEntry("DISPUTED", actor.id) } },
      { returnDocument: "after", session },
    ).lean<LeanContract>();
    if (!updated) throw new ConflictError(CHANGED_UNDERNEATH);
    await DisputeModel.create(
      [
        {
          _id: disputeId,
          contract: contract._id,
          milestone: input.milestoneId ? toObjectId(input.milestoneId) : null,
          raisedBy: toObjectId(actor.id),
          against,
          reason: input.reason,
          description: input.description,
          evidence: toFileRefAttrs(evidence),
          status: "OPEN",
          isDemo: Boolean(contract.isDemo),
        },
      ],
      { session: session ?? undefined },
    );
    await attachFileContext(actor, evidence.map((file) => file.file), { type: "DISPUTE", id: disputeId.toHexString() }, session);
    await notify({
      userId: against.toHexString(),
      type: "DISPUTE_OPENED",
      title: "Dispute opened",
      body: `${actor.fullName} opened a dispute on "${contract.title}". The FORGE team will review it; milestone changes are paused until then. You can add your own evidence.`,
      link: contractPathFor(party === "CLIENT" ? "FREELANCER" : "CLIENT", contract._id.toHexString()),
      data: { contractId: contract._id.toHexString(), disputeId: disputeId.toHexString() },
      email: { subject: `Dispute opened: ${contract.title}`, category: "CONTRACTS" },
      session,
    });
    await recordAudit({
      actor,
      action: "dispute.opened",
      targetType: "dispute",
      targetId: disputeId.toHexString(),
      targetUserId: against.toHexString(),
      metadata: { contractId: contract._id.toHexString(), reason: input.reason },
      session,
    });
  });
  await postContractUpdate(contract, `${actor.fullName} opened a dispute. The FORGE team will review it; milestone changes are paused until then.`);
  return { disputeId: disputeId.toHexString(), contractId: contract._id.toHexString() };
}

export async function addDisputeEvidence(actor: Actor, input: AddDisputeEvidenceValues): Promise<DisputeChangeResult> {
  if (!can(actor.role, "dispute.create")) throw new ForbiddenError("Only the parties of a contract can add evidence.");
  const dispute = await loadDispute(input.disputeId);
  const { contract, party } = await loadDisputeContractForParty(actor, dispute);
  if (!isOpen(dispute.status)) throw new ConflictError("This dispute is closed, so evidence can't be added.");
  const known = new Set(dispute.evidence.map((file) => file.file.toHexString()));
  const files = (await getOwnedFileRefs(actor, input.evidence, { purposes: ["DISPUTE_EVIDENCE"], field: "evidence" })).filter(
    (file) => !known.has(file.file),
  );
  if (files.length === 0) throw new ValidationError(undefined, { evidence: ["These files are already part of the dispute."] });
  const room = DISPUTE_EVIDENCE_MAX - files.length;
  if (room < 0) throw new ValidationError(undefined, { evidence: [`A dispute can have at most ${DISPUTE_EVIDENCE_MAX} files.`] });
  const other = party === "CLIENT" ? contract.freelancer : contract.client;
  await withTransaction(async (session) => {
    const updated = await DisputeModel.findOneAndUpdate(
      // `evidence.<room>` missing means there is space for every new file.
      { _id: dispute._id, status: { $in: [...OPEN_DISPUTE_STATUSES] }, [`evidence.${room}`]: { $exists: false } },
      { $push: { evidence: { $each: toFileRefAttrs(files) } } },
      { returnDocument: "after", session },
    ).lean<LeanDispute>();
    if (!updated) {
      const current = await DisputeModel.findById(dispute._id).select({ status: 1 }).session(session).lean();
      if (current && isOpen(current.status)) {
        throw new ValidationError(undefined, { evidence: [`A dispute can have at most ${DISPUTE_EVIDENCE_MAX} files.`] });
      }
      throw new ConflictError("This dispute is closed, so evidence can't be added.");
    }
    await attachFileContext(actor, files.map((file) => file.file), { type: "DISPUTE", id: dispute._id.toHexString() }, session);
    await notify({
      userId: other.toHexString(),
      type: "DISPUTE_UPDATED",
      title: "New dispute evidence",
      body: `${actor.fullName} added evidence to the dispute on "${contract.title}".`,
      link: contractPathFor(party === "CLIENT" ? "FREELANCER" : "CLIENT", contract._id.toHexString()),
      data: { contractId: contract._id.toHexString(), disputeId: dispute._id.toHexString() },
      email: false,
      session,
    });
    await recordAudit({
      actor,
      action: "dispute.evidence_added",
      targetType: "dispute",
      targetId: dispute._id.toHexString(),
      metadata: { files: files.length },
      session,
    });
  });
  return { disputeId: dispute._id.toHexString(), contractId: contract._id.toHexString() };
}

// FORGE team (F8's admin pages) -----------------------------------------------------------------

async function notifyParties(
  contract: LeanContract,
  message: { type: "DISPUTE_UPDATED" | "DISPUTE_RESOLVED"; title: string; body: string; disputeId: string; email: boolean },
  session: ClientSession | null,
): Promise<void> {
  for (const party of ["CLIENT", "FREELANCER"] as const) {
    await notify({
      userId: (party === "CLIENT" ? contract.client : contract.freelancer).toHexString(),
      type: message.type,
      title: message.title,
      body: message.body,
      link: contractPathFor(party, contract._id.toHexString()),
      data: { contractId: contract._id.toHexString(), disputeId: message.disputeId },
      email: message.email ? { subject: `${message.title}: ${contract.title}`, category: "CONTRACTS" } : false,
      session,
    });
  }
}

/** admin.disputes.manage: OPEN → UNDER_REVIEW (audited; both parties are told). */
export async function setDisputeUnderReview(actor: Actor, disputeId: string): Promise<DisputeChangeResult> {
  assertDisputeAdmin(actor);
  const dispute = await loadDispute(disputeId);
  assertSameDataRealm(actor, dispute);
  if (dispute.status !== "OPEN") {
    throw new ConflictError(dispute.status === "UNDER_REVIEW" ? "This dispute is already under review." : "This dispute is closed.");
  }
  const contract = await loadDisputeContract(dispute);
  await withTransaction(async (session) => {
    const updated = await DisputeModel.findOneAndUpdate(
      { _id: dispute._id, status: "OPEN" },
      { $set: { status: "UNDER_REVIEW" } },
      { returnDocument: "after", session },
    ).lean<LeanDispute>();
    if (!updated) throw new ConflictError("This dispute was just changed. Refresh the page and try again.");
    await recordAudit({
      actor,
      action: "dispute.under_review",
      targetType: "dispute",
      targetId: dispute._id.toHexString(),
      metadata: { contractId: contract._id.toHexString() },
      session,
    });
    await notifyParties(
      contract,
      {
        type: "DISPUTE_UPDATED",
        title: "Dispute under review",
        body: `The FORGE team is reviewing the dispute on "${contract.title}".`,
        disputeId: dispute._id.toHexString(),
        email: false,
      },
      session,
    );
  });
  return { disputeId: dispute._id.toHexString(), contractId: contract._id.toHexString() };
}

/** admin.disputes.manage: an internal note on the dispute (audited; not shown to the parties). */
export async function addDisputeNote(actor: Actor, disputeId: string, body: string): Promise<DisputeChangeResult> {
  assertDisputeAdmin(actor);
  const text = body.trim();
  if (!text) throw new ValidationError(undefined, { body: ["This field is required."] });
  const dispute = await loadDispute(disputeId);
  assertSameDataRealm(actor, dispute);
  await withTransaction(async (session) => {
    await DisputeModel.updateOne(
      { _id: dispute._id },
      { $push: { notes: { by: toObjectId(actor.id), body: text, at: new Date() } } },
      { session: session ?? undefined, runValidators: true },
    );
    await recordAudit({
      actor,
      action: "dispute.note_added",
      targetType: "dispute",
      targetId: dispute._id.toHexString(),
      metadata: { contractId: dispute.contract.toHexString() },
      session,
    });
  });
  return { disputeId: dispute._id.toHexString(), contractId: dispute.contract.toHexString() };
}

const OUTCOME_SUMMARY: Record<DisputeOutcome, string> = {
  RESUME_CONTRACT: "The contract is active again and work can continue.",
  COMPLETE_CONTRACT: "The contract is completed and you can review each other.",
  CANCEL_CONTRACT: "The contract is cancelled.",
};

/**
 * admin.disputes.manage: records the outcome and moves the contract out of
 * DISPUTED (ACTIVE, COMPLETED with reviews open, or CANCELLED). Audited; both
 * parties are told.
 */
export async function resolveDispute(
  actor: Actor,
  disputeId: string,
  input: { outcome: DisputeOutcome; note: string },
): Promise<void> {
  assertDisputeAdmin(actor);
  const note = input.note.trim();
  if (!note) throw new ValidationError(undefined, { note: ["Explain the decision."] });
  const dispute = await loadDispute(disputeId);
  assertSameDataRealm(actor, dispute);
  if (!isOpen(dispute.status)) throw new ConflictError("This dispute is already resolved.");
  const contract = await loadDisputeContract(dispute);
  if (contract.status !== "DISPUTED") throw new ConflictError("The contract is not in dispute any more. Refresh the page.");
  await withTransaction(async (session) => {
    const resolved = await DisputeModel.findOneAndUpdate(
      { _id: dispute._id, status: { $in: [...OPEN_DISPUTE_STATUSES] } },
      { $set: { status: "RESOLVED", resolution: { outcome: input.outcome, note, by: toObjectId(actor.id), at: new Date() } } },
      { returnDocument: "after", session },
    ).lean<LeanDispute>();
    if (!resolved) throw new ConflictError("This dispute was just changed. Refresh the page and try again.");
    const statusNote = `Dispute resolved: ${DISPUTE_OUTCOME_LABELS[input.outcome]}`;
    if (input.outcome === "RESUME_CONTRACT") {
      const resumed = await ContractModel.findOneAndUpdate(
        { _id: contract._id, status: "DISPUTED" },
        { $set: { status: "ACTIVE" }, $push: { statusHistory: statusEntry("ACTIVE", actor.id, statusNote) } },
        { returnDocument: "after", session },
      ).lean<LeanContract>();
      if (!resumed) throw new ConflictError(CHANGED_UNDERNEATH);
    } else if (input.outcome === "COMPLETE_CONTRACT") {
      await markContractCompleted(contract, { from: "DISPUTED", by: actor.id, note: statusNote, session });
    } else {
      await markContractCancelled(contract, { from: "DISPUTED", by: actor.id, reason: note, note: statusNote, session });
    }
    await recordAudit({
      actor,
      action: "dispute.resolved",
      targetType: "dispute",
      targetId: dispute._id.toHexString(),
      metadata: { contractId: contract._id.toHexString(), outcome: input.outcome },
      session,
    });
    await notifyParties(
      contract,
      {
        type: "DISPUTE_RESOLVED",
        title: "Dispute resolved",
        body: `The FORGE team resolved the dispute on "${contract.title}". ${OUTCOME_SUMMARY[input.outcome]} ${note}`,
        disputeId: dispute._id.toHexString(),
        email: true,
      },
      session,
    );
  });
  await postContractUpdate(contract, `The FORGE team resolved the dispute. ${OUTCOME_SUMMARY[input.outcome]}`);
}
