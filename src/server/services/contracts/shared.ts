import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { ContractStatus } from "@/lib/domain/enums";
import { can } from "@/server/auth/rbac";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { EmailNotVerifiedError, ForbiddenError, NotFoundError } from "@/server/errors";
import { logger } from "@/server/logger";
import { ContractModel, type ContractAttrs } from "@/server/models/contract";
import { MilestoneModel, type MilestoneAttrs } from "@/server/models/milestone";
import { UserModel } from "@/server/models/user";
import { assertSameDataRealm } from "@/server/security/demo-guard";

/**
 * Helpers shared by the contract, milestone, dispute and review services
 * (F5): loading a contract or milestone for one of its two parties, the
 * links each party uses, and the best-effort system message posted to the
 * contract's conversation.
 *
 * Access: only the contract's client and freelancer can read or change it;
 * anyone else gets the same "not found" as for a missing contract.
 */

export type LeanContract = LeanDocument<ContractAttrs>;
export type LeanMilestone = LeanDocument<MilestoneAttrs>;
export type ContractParty = "CLIENT" | "FREELANCER";

export const CONTRACT_NOT_FOUND = "Contract not found.";
export const MILESTONE_NOT_FOUND = "Milestone not found.";
export const CHANGED_UNDERNEATH = "This contract was just changed. Refresh the page and try again.";

export function contractNotFound(): NotFoundError {
  return new NotFoundError(CONTRACT_NOT_FOUND);
}

export function milestoneNotFound(): NotFoundError {
  return new NotFoundError(MILESTONE_NOT_FOUND);
}

/** The member checks every contract mutation repeats in the service: a client or freelancer with a verified email. */
export function assertCanParticipate(actor: Actor): void {
  if ((actor.role !== "CLIENT" && actor.role !== "FREELANCER") || !can(actor.role, "contract.participate")) {
    throw new ForbiddenError("Only clients and freelancers can work on contracts.");
  }
  if (!actor.emailVerified) throw new EmailNotVerifiedError();
}

export function partyOf(contract: Pick<LeanContract, "client" | "freelancer">, userId: string): ContractParty | null {
  if (contract.client.toHexString() === userId) return "CLIENT";
  if (contract.freelancer.toHexString() === userId) return "FREELANCER";
  return null;
}

/** Where each party opens a contract. */
export function contractPathFor(party: ContractParty, contractId: string): string {
  return party === "CLIENT" ? `/client/contracts/${contractId}` : `/dashboard/projects/${contractId}`;
}

export function otherPartyOf(contract: Pick<LeanContract, "client" | "freelancer">, party: ContractParty): Types.ObjectId {
  return party === "CLIENT" ? contract.freelancer : contract.client;
}

export async function loadContract(contractId: string, session: ClientSession | null = null): Promise<LeanContract | null> {
  if (!isObjectIdString(contractId)) return null;
  await connectDB();
  return ContractModel.findById(toObjectId(contractId)).session(session).lean<LeanContract>();
}

/** A contract the viewer is a party to (reads). */
export async function loadContractForViewer(
  viewer: Pick<Viewer, "id">,
  contractId: string,
): Promise<{ contract: LeanContract; party: ContractParty }> {
  const contract = await loadContract(contractId);
  const party = contract ? partyOf(contract, viewer.id) : null;
  if (!contract || !party) throw contractNotFound();
  return { contract, party };
}

/**
 * A contract the actor is a party to, for a mutation: member checks, party
 * check (optionally a specific side) and the demo realm rule.
 */
export async function loadContractForActor(
  actor: Actor,
  contractId: string,
  options: { as?: ContractParty; session?: ClientSession | null; forbiddenMessage?: string } = {},
): Promise<{ contract: LeanContract; party: ContractParty }> {
  assertCanParticipate(actor);
  const contract = await loadContract(contractId, options.session ?? null);
  const party = contract ? partyOf(contract, actor.id) : null;
  if (!contract || !party) throw contractNotFound();
  assertSameDataRealm(actor, contract);
  if (options.as && party !== options.as) {
    throw new ForbiddenError(
      options.forbiddenMessage ??
        (options.as === "CLIENT" ? "Only the client can do this." : "Only the freelancer can do this."),
    );
  }
  return { contract, party };
}

/** A milestone and its contract, for one of the contract's parties (mutations). */
export async function loadMilestoneForActor(
  actor: Actor,
  milestoneId: string,
  options: { as?: ContractParty; forbiddenMessage?: string } = {},
): Promise<{ milestone: LeanMilestone; contract: LeanContract; party: ContractParty }> {
  assertCanParticipate(actor);
  if (!isObjectIdString(milestoneId)) throw milestoneNotFound();
  await connectDB();
  const milestone = await MilestoneModel.findById(toObjectId(milestoneId)).lean<LeanMilestone>();
  if (!milestone) throw milestoneNotFound();
  const contract = await ContractModel.findById(milestone.contract).lean<LeanContract>();
  const party = contract ? partyOf(contract, actor.id) : null;
  if (!contract || !party) throw milestoneNotFound();
  assertSameDataRealm(actor, contract);
  if (options.as && party !== options.as) {
    throw new ForbiddenError(
      options.forbiddenMessage ??
        (options.as === "CLIENT" ? "Only the client can do this." : "Only the freelancer can do this."),
    );
  }
  return { milestone, contract, party };
}

/** Status history entry for `$push`. */
export function statusEntry(status: ContractStatus, by: string | null, note: string | null = null, at = new Date()) {
  return { status, at, by: by ? toObjectId(by) : null, note };
}

export const FORMER_MEMBER = "Former member";

/** Display names of users (deleted or missing accounts read "Former member"). */
export async function loadUserNames(ids: readonly Types.ObjectId[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.map((id) => id.toHexString()))];
  if (unique.length === 0) return new Map();
  const users = await UserModel.find({ _id: { $in: unique.map(toObjectId) } }).select({ fullName: 1, deletedAt: 1 }).lean();
  return new Map(users.map((user) => [user._id.toHexString(), user.deletedAt ? FORMER_MEMBER : user.fullName]));
}

export async function userName(id: Types.ObjectId): Promise<string> {
  return (await loadUserNames([id])).get(id.toHexString()) ?? FORMER_MEMBER;
}

/**
 * Posts a system message to the contract's conversation (F6), creating the
 * conversation when needed. Runs after the change has committed and never
 * fails the operation: the notification already told the other party.
 */
export async function postContractUpdate(
  contract: Pick<LeanContract, "_id" | "client" | "freelancer" | "job" | "proposal" | "isDemo">,
  body: string,
): Promise<void> {
  try {
    const { ensureConversation, postSystemMessage } = await import("@/server/services/messaging/service");
    const { conversationId } = await ensureConversation({
      participantIds: [contract.client.toHexString(), contract.freelancer.toHexString()],
      context: {
        type: "CONTRACT",
        contractId: contract._id.toHexString(),
        jobId: contract.job.toHexString(),
        proposalId: contract.proposal.toHexString(),
      },
      isDemo: Boolean(contract.isDemo),
    });
    await postSystemMessage(conversationId, body);
  } catch (error) {
    logger.warn("contracts.system_message_failed", { contractId: contract._id.toHexString(), error });
  }
}
