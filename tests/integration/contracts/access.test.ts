import { describe, expect, it, vi } from "vitest";
import { addMilestoneSchema, submitMilestoneSchema, updateMilestoneSchema } from "@/lib/validation/milestones";
import { toObjectId } from "@/server/db/dto";
import { DemoRestrictedError, ForbiddenError, NotFoundError } from "@/server/errors";
import { ContractModel } from "@/server/models/contract";
import { DisputeModel } from "@/server/models/dispute";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import { ReviewModel } from "@/server/models/review";
import { getContractWorkspace, listContracts } from "@/server/services/contracts/read";
import {
  acceptOffer,
  cancelContract,
  completeContract,
  declineOffer,
  withdrawOffer,
} from "@/server/services/contracts/service";
import { addDisputeEvidence, openDispute } from "@/server/services/disputes/service";
import {
  addMilestone,
  approveMilestone,
  cancelMilestone,
  confirmPaymentReceived,
  recordOffPlatformPayment,
  requestChanges,
  startMilestone,
  submitMilestone,
  updateMilestone,
} from "@/server/services/milestones/service";
import { createReview } from "@/server/services/reviews/service";
import { actorFromUser, createAdminUser, createDispute } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { activeSetup, clientMember, freelancerMember, offerSetup, supportViewOf, type Member } from "./helpers";

vi.mock("@/server/services/messaging/service", () => ({
  ensureConversation: vi.fn(async () => ({ conversationId: "64b7f0c2a1b2c3d4e5f60799" })),
  postSystemMessage: vi.fn(async () => undefined),
}));

setupTestDatabase();

async function snapshot(contractId: string) {
  const [contract, milestones, disputes, reviews, notifications] = await Promise.all([
    ContractModel.findById(contractId).lean(),
    MilestoneModel.find({ contract: contractId }).sort({ order: 1 }).lean(),
    DisputeModel.countDocuments(),
    ReviewModel.countDocuments(),
    NotificationModel.countDocuments(),
  ]);
  return JSON.stringify({ contract, milestones, disputes, reviews, notifications });
}

function everyMutation(outsider: Member, contractId: string, milestoneId: string, disputeId: string) {
  const actor = outsider.actor;
  return [
    acceptOffer(actor, contractId),
    declineOffer(actor, { contractId, reason: "Not for me." }),
    withdrawOffer(actor, { contractId, reason: "Not needed." }),
    completeContract(actor, contractId),
    cancelContract(actor, { contractId, reason: "I want to cancel this contract." }),
    startMilestone(actor, milestoneId),
    submitMilestone(actor, submitMilestoneSchema.parse({ milestoneId, note: "Done.", links: [], fileIds: [] })),
    approveMilestone(actor, { milestoneId, feedback: null }),
    requestChanges(actor, { milestoneId, note: "Please change the colours." }),
    addMilestone(actor, addMilestoneSchema.parse({ contractId, title: "Extra work", amount: "500" })),
    updateMilestone(actor, updateMilestoneSchema.parse({ milestoneId, title: "Renamed", amount: "500" })),
    cancelMilestone(actor, milestoneId),
    recordOffPlatformPayment(actor, { milestoneId, reference: null }),
    confirmPaymentReceived(actor, milestoneId),
    openDispute(actor, {
      contractId,
      milestoneId: null,
      reason: "QUALITY",
      description: "The delivered work does not match the agreed scope at all.",
      evidence: [],
    }),
    addDisputeEvidence(actor, { disputeId, evidence: ["64b7f0c2a1b2c3d4e5f60aaa"] }),
    createReview(actor, { contractId, rating: 1, comment: null }),
  ];
}

describe("people who are not a party of the contract", () => {
  it("can't read it or see it in their lists", async () => {
    const setup = await activeSetup();
    for (const outsider of [await clientMember(), await freelancerMember()]) {
      expect(await catchError(getContractWorkspace(outsider.actor, setup.contractId))).toBeInstanceOf(NotFoundError);
      const list = await listContracts(outsider.actor, { tab: "active", params: { page: 1, pageSize: 20 } });
      expect(list.total).toBe(0);
      expect(list.counts).toEqual({ offers: 0, active: 0, completed: 0, closed: 0 });
    }
    const admin = actorFromUser(await createAdminUser());
    expect(await catchError(getContractWorkspace(admin, setup.contractId))).toBeInstanceOf(NotFoundError);
  });

  it("can't change anything on it", async () => {
    const setup = await activeSetup();
    const milestoneId = setup.milestoneIds[0] ?? "";
    const dispute = await createDispute({ contract: toObjectId(setup.contractId) });
    const before = await snapshot(setup.contractId);
    for (const outsider of [await clientMember(), await freelancerMember()]) {
      const results = await Promise.allSettled(everyMutation(outsider, setup.contractId, milestoneId, dispute._id.toHexString()));
      for (const result of results) {
        expect(result.status).toBe("rejected");
        if (result.status === "rejected") expect(result.reason).toBeInstanceOf(NotFoundError);
      }
    }
    expect(await snapshot(setup.contractId)).toBe(before);
  });

  it("admins without a contract role can't act as a party", async () => {
    const setup = await offerSetup();
    const admin = actorFromUser(await createAdminUser());
    expect(await catchError(acceptOffer(admin, setup.contractId))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(cancelContract(admin, { contractId: setup.contractId, reason: "Cancelling as staff." }))).toBeInstanceOf(
      ForbiddenError,
    );
  });
});

describe("the parties", () => {
  it("read the contract, also in a support view", async () => {
    const setup = await activeSetup();
    expect((await getContractWorkspace(setup.client.actor, setup.contractId)).viewerParty).toBe("CLIENT");
    expect((await getContractWorkspace(setup.freelancer.actor, setup.contractId)).viewerParty).toBe("FREELANCER");
    const support = await getContractWorkspace(supportViewOf(setup.freelancer), setup.contractId);
    expect(support.contract.id).toBe(setup.contractId);
  });

  it("can't act across the demo boundary", async () => {
    const setup = await activeSetup({ isDemo: true });
    const realFreelancer = { ...setup.freelancer.actor, isDemo: false };
    const error = await catchError(startMilestone(realFreelancer, setup.milestoneIds[0] ?? ""));
    expect(error).toBeInstanceOf(DemoRestrictedError);
    expect((await MilestoneModel.findById(setup.milestoneIds[0]).orFail().lean()).status).toBe("PENDING");
  });
});
