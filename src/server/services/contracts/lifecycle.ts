import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { ContractStatus, MilestoneStatus } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { toObjectId } from "@/server/db/dto";
import { ConflictError } from "@/server/errors";
import { ContractModel } from "@/server/models/contract";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { MilestoneModel } from "@/server/models/milestone";
import { CHANGED_UNDERNEATH, statusEntry, type LeanContract } from "./shared";

/**
 * Contract end states shared by the contract and dispute services (F5):
 * completion (reviews open, the freelancer's completed-jobs count goes up)
 * and cancellation (open milestones are cancelled; approved ones stay, with
 * their payment status, so they can still be settled). Each is a conditional
 * update from the status the caller saw; call them inside `withTransaction`.
 */

/** Milestones that are neither approved nor cancelled. */
export const OPEN_MILESTONE_STATUSES = [
  "PENDING",
  "IN_PROGRESS",
  "SUBMITTED",
  "CHANGES_REQUESTED",
] as const satisfies readonly MilestoneStatus[];

/** Contract statuses in which a contract is over. */
export const CLOSED_CONTRACT_STATUSES = ["COMPLETED", "CANCELLED", "DECLINED"] as const satisfies readonly ContractStatus[];

export async function cancelOpenMilestones(contractId: Types.ObjectId, session: ClientSession | null): Promise<number> {
  const result = await MilestoneModel.updateMany(
    { contract: contractId, status: { $in: [...OPEN_MILESTONE_STATUSES] } },
    { $set: { status: "CANCELLED" } },
    { session: session ?? undefined },
  );
  return result.modifiedCount;
}

export async function markContractCompleted(
  contract: LeanContract,
  options: { from: ContractStatus; by: string; note?: string | null; session: ClientSession | null },
): Promise<LeanContract> {
  const now = new Date();
  const note = options.note ? options.note.slice(0, LIMITS.contract.statusNoteMax) : null;
  const updated = await ContractModel.findOneAndUpdate(
    { _id: contract._id, status: options.from },
    {
      $set: { status: "COMPLETED", completedAt: now, reviewsEnabledAt: now },
      $push: { statusHistory: statusEntry("COMPLETED", options.by, note, now) },
    },
    { returnDocument: "after", session: options.session },
  ).lean<LeanContract>();
  if (!updated) throw new ConflictError(CHANGED_UNDERNEATH);
  await cancelOpenMilestones(contract._id, options.session);
  await FreelancerProfileModel.updateOne(
    { user: contract.freelancer },
    { $inc: { jobsCompleted: 1 } },
    { session: options.session ?? undefined },
  );
  return updated;
}

export async function markContractCancelled(
  contract: LeanContract,
  options: { from: ContractStatus; by: string; reason: string; note?: string | null; session: ClientSession | null },
): Promise<LeanContract> {
  const now = new Date();
  const reason = options.reason.slice(0, LIMITS.contract.cancellationReasonMax);
  const note = options.note ? options.note.slice(0, LIMITS.contract.statusNoteMax) : null;
  const updated = await ContractModel.findOneAndUpdate(
    { _id: contract._id, status: options.from },
    {
      $set: { status: "CANCELLED", cancellation: { by: toObjectId(options.by), reason, at: now } },
      $push: { statusHistory: statusEntry("CANCELLED", options.by, note, now) },
    },
    { returnDocument: "after", session: options.session },
  ).lean<LeanContract>();
  if (!updated) throw new ConflictError(CHANGED_UNDERNEATH);
  await cancelOpenMilestones(contract._id, options.session);
  return updated;
}
