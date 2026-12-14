import { describe, expect, it, vi } from "vitest";
import { submitMilestoneSchema } from "@/lib/validation/milestones";
import { ConflictError, ForbiddenError } from "@/server/errors";
import { ContractModel } from "@/server/models/contract";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { MilestoneModel } from "@/server/models/milestone";
import { getContractWorkspace } from "@/server/services/contracts/read";
import { cancelContract, completeContract } from "@/server/services/contracts/service";
import { openDispute } from "@/server/services/disputes/service";
import { approveMilestone, cancelMilestone, startMilestone, submitMilestone } from "@/server/services/milestones/service";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { activeSetup, auditEntries, notificationsOf, offerSetup, type OfferSetup } from "./helpers";

vi.mock("@/server/services/messaging/service", () => ({
  ensureConversation: vi.fn(async () => ({ conversationId: "64b7f0c2a1b2c3d4e5f60799" })),
  postSystemMessage: vi.fn(async () => undefined),
}));

setupTestDatabase();

async function approve(setup: OfferSetup, milestoneId: string): Promise<void> {
  await startMilestone(setup.freelancer.actor, milestoneId);
  await submitMilestone(setup.freelancer.actor, submitMilestoneSchema.parse({ milestoneId, note: "Done.", links: [], fileIds: [] }));
  await approveMilestone(setup.client.actor, { milestoneId, feedback: null });
}

function ids(setup: OfferSetup): [string, string] {
  const [first, second] = setup.milestoneIds;
  if (!first || !second) throw new Error("expected two milestones");
  return [first, second];
}

describe("completing a contract", () => {
  it("needs every milestone approved or cancelled", async () => {
    const setup = await activeSetup();
    const [first, second] = ids(setup);
    await approve(setup, first);
    expect(await catchError(completeContract(setup.client.actor, setup.contractId))).toBeInstanceOf(ConflictError);
    await cancelMilestone(setup.client.actor, second);
    await completeContract(setup.client.actor, setup.contractId);
    expect((await ContractModel.findById(setup.contractId).orFail().lean()).status).toBe("COMPLETED");
  });

  it("needs at least one approved milestone", async () => {
    const setup = await activeSetup({ form: { amount: "100", milestones: [{ title: "Only part", amount: "100" }] } });
    expect(await catchError(completeContract(setup.client.actor, setup.contractId))).toBeInstanceOf(ConflictError);
    expect((await getContractWorkspace(setup.client.actor, setup.contractId)).can.complete).toBe(false);
  });

  it("is the client's call, once", async () => {
    const setup = await activeSetup();
    const [first, second] = ids(setup);
    await approve(setup, first);
    await approve(setup, second);
    expect(await catchError(completeContract(setup.freelancer.actor, setup.contractId))).toBeInstanceOf(ForbiddenError);
    const results = await Promise.allSettled([
      completeContract(setup.client.actor, setup.contractId),
      completeContract(setup.client.actor, setup.contractId),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await FreelancerProfileModel.findOne({ user: setup.freelancer.user._id }).orFail().lean()).jobsCompleted).toBe(1);
  });

  it("is not possible before the offer is accepted", async () => {
    const setup = await offerSetup();
    expect(await catchError(completeContract(setup.client.actor, setup.contractId))).toBeInstanceOf(ConflictError);
  });
});

describe("cancelling a contract", () => {
  it("either party can cancel an active contract with a reason; approved work keeps its payment status", async () => {
    const setup = await activeSetup();
    const [first, second] = ids(setup);
    await approve(setup, first);
    await cancelContract(setup.freelancer.actor, { contractId: setup.contractId, reason: "I can no longer take on this project." });
    const contract = await ContractModel.findById(setup.contractId).orFail().lean();
    expect(contract.status).toBe("CANCELLED");
    expect(contract.cancellation).toMatchObject({ reason: "I can no longer take on this project." });
    expect(contract.cancellation?.by.equals(setup.freelancer.user._id)).toBe(true);
    const milestones = await MilestoneModel.find({ contract: setup.contractId }).sort({ order: 1 }).lean();
    expect(milestones.map((milestone) => [milestone._id.toHexString(), milestone.status, milestone.payment.status])).toEqual([
      [first, "APPROVED", "UNPAID"],
      [second, "CANCELLED", "UNPAID"],
    ]);
    expect(await notificationsOf(setup.client.user._id, "CONTRACT_CANCELLED")).toHaveLength(1);
    const [audit] = await auditEntries("contract.cancelled");
    expect(audit?.targetId).toBe(setup.contractId);

    const view = await getContractWorkspace(setup.client.actor, setup.contractId);
    expect(view.totals.approvedUnpaid).toBe(1_200_000);
    expect(view.contract.cancellation).toMatchObject({ byParty: "FREELANCER" });
  });

  it("is blocked while a dispute is open", async () => {
    const setup = await activeSetup();
    await openDispute(setup.client.actor, {
      contractId: setup.contractId,
      milestoneId: null,
      reason: "MISSED_DEADLINE",
      description: "The first milestone is two weeks late without any update.",
      evidence: [],
    });
    const error = await catchError(cancelContract(setup.client.actor, { contractId: setup.contractId, reason: "Too late, cancelling now." }));
    expect(error).toBeInstanceOf(ConflictError);
    expect((await ContractModel.findById(setup.contractId).orFail().lean()).status).toBe("DISPUTED");
  });

  it("offers are withdrawn or declined, not cancelled", async () => {
    const setup = await offerSetup();
    expect(await catchError(cancelContract(setup.client.actor, { contractId: setup.contractId, reason: "Changed our plans." }))).toBeInstanceOf(
      ConflictError,
    );
  });

  it("closed contracts can't be cancelled again", async () => {
    const setup = await activeSetup();
    await cancelContract(setup.client.actor, { contractId: setup.contractId, reason: "Budget was cut this quarter." });
    expect(await catchError(cancelContract(setup.freelancer.actor, { contractId: setup.contractId, reason: "Also cancelling." }))).toBeInstanceOf(
      ConflictError,
    );
  });
});
