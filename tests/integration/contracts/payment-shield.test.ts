import type { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";
import {
  acceptOfferAction,
  cancelContractAction,
  completeContractAction,
  createContractAction,
  declineOfferAction,
  withdrawOfferAction,
} from "@/server/actions/contracts";
import { addDisputeEvidenceAction, openDisputeAction } from "@/server/actions/disputes";
import {
  addMilestoneAction,
  approveMilestoneAction,
  cancelMilestoneAction,
  confirmPaymentAction,
  recordPaymentAction,
  requestChangesAction,
  startMilestoneAction,
  submitMilestoneAction,
  updateMilestoneAction,
} from "@/server/actions/milestones";
import { createReportAction } from "@/server/actions/reports";
import { createReviewAction } from "@/server/actions/reviews";
import { toObjectId } from "@/server/db/dto";
import { ContractModel } from "@/server/models/contract";
import { DisputeModel } from "@/server/models/dispute";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import { ProposalModel } from "@/server/models/proposal";
import { ReportModel } from "@/server/models/report";
import { ReviewModel } from "@/server/models/review";
import { TransactionModel } from "@/server/models/transaction";
import {
  createClientUser,
  createContract,
  createDispute,
  createFreelancerUser,
  createJob,
  createMilestone,
  createProposal,
  type MembershipFixture,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { getRevalidatedPaths } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";
import { contractForm } from "./helpers";

vi.mock("@/server/services/messaging/service", () => ({
  ensureConversation: vi.fn(async () => ({ conversationId: "64b7f0c2a1b2c3d4e5f60799" })),
  postSystemMessage: vi.fn(async () => undefined),
}));

setupTestDatabase();

/** Membership states without access (§18): every F5 action must refuse them. */
const WITHOUT_ACCESS = ["none", "pending", "failed", "expired"] as const satisfies readonly MembershipFixture[];
const MEMBERSHIP_REQUIRED = { ok: false, error: { code: "MEMBERSHIP_REQUIRED" } };
const DESCRIPTION = "The delivered work does not match the agreed scope at all.";

async function signedIn(role: "CLIENT" | "FREELANCER", membership: MembershipFixture) {
  const account = await createPasswordUser({ role, membership });
  await signIn(account.email);
  return { ...account, id: toObjectId(account.userId) };
}

/** Contracts in several states with `client` and `freelancer` as the parties. */
async function contractsBetween(client: Types.ObjectId, freelancer: Types.ObjectId) {
  const job = await createJob({ client });
  const proposal = await createProposal({ job: job._id, freelancer });
  // One job per contract: a freelancer sends one proposal per job.
  const contract = async (status: "PENDING_ACCEPTANCE" | "ACTIVE" | "COMPLETED") => {
    const hired = await createJob({ client });
    const accepted = await createProposal({ job: hired._id, freelancer, status: "ACCEPTED" });
    const completion = status === "COMPLETED" ? { completedAt: new Date(), reviewsEnabledAt: new Date() } : {};
    return createContract({ proposal: accepted._id, status, ...completion });
  };
  const offer = await contract("PENDING_ACCEPTANCE");
  const active = await contract("ACTIVE");
  const completed = await contract("COMPLETED");
  const pending = await createMilestone({ contract: active._id, status: "PENDING" });
  const inProgress = await createMilestone({ contract: active._id, status: "IN_PROGRESS" });
  const submitted = await createMilestone({ contract: active._id, status: "SUBMITTED" });
  const approved = await createMilestone({ contract: active._id, status: "APPROVED" });
  const recorded = await createMilestone({ contract: active._id, status: "APPROVED", payment: { status: "RECORDED_OFF_PLATFORM" } });
  const dispute = await createDispute({ contract: active._id, raisedBy: client, against: freelancer });
  return { job, proposal, offer, active, completed, pending, inProgress, submitted, approved, recorded, dispute };
}

async function snapshot() {
  const [contracts, milestones, disputes, reviews, reports, transactions, notifications, proposals] = await Promise.all([
    ContractModel.find().sort({ _id: 1 }).lean(),
    MilestoneModel.find().sort({ _id: 1 }).lean(),
    DisputeModel.find().sort({ _id: 1 }).lean(),
    ReviewModel.countDocuments(),
    ReportModel.countDocuments(),
    TransactionModel.countDocuments({ kind: { $ne: "SUBSCRIPTION_PAYMENT" } }),
    NotificationModel.countDocuments(),
    ProposalModel.find().sort({ _id: 1 }).lean(),
  ]);
  return JSON.stringify({ contracts, milestones, disputes, reviews, reports, transactions, notifications, proposals });
}

describe.each(WITHOUT_ACCESS)("a client whose membership is %s", (membership) => {
  it("can't hire, manage contracts, review, dispute or report", async () => {
    const client = await signedIn("CLIENT", membership);
    const freelancer = await createFreelancerUser();
    const fixtures = await contractsBetween(client.id, freelancer._id);
    const before = await snapshot();

    const results = [
      await createContractAction(contractForm(fixtures.proposal._id.toHexString())),
      await withdrawOfferAction({ contractId: fixtures.offer._id.toHexString(), reason: "We changed our plans." }),
      await completeContractAction({ contractId: fixtures.active._id.toHexString() }),
      await cancelContractAction({ contractId: fixtures.active._id.toHexString(), reason: "The budget was cut this quarter." }),
      await approveMilestoneAction({ milestoneId: fixtures.submitted._id.toHexString(), feedback: "" }),
      await requestChangesAction({ milestoneId: fixtures.submitted._id.toHexString(), note: "Please change the header colours." }),
      await addMilestoneAction({ contractId: fixtures.active._id.toHexString(), title: "Extra work", amount: "500" }),
      await updateMilestoneAction({ milestoneId: fixtures.pending._id.toHexString(), title: "Renamed", amount: "500" }),
      await cancelMilestoneAction({ milestoneId: fixtures.pending._id.toHexString() }),
      await recordPaymentAction({ milestoneId: fixtures.approved._id.toHexString(), reference: "UPI 1" }),
      await openDisputeAction({ contractId: fixtures.active._id.toHexString(), reason: "QUALITY", description: DESCRIPTION, evidence: [] }),
      await addDisputeEvidenceAction({ disputeId: fixtures.dispute._id.toHexString(), evidence: ["64b7f0c2a1b2c3d4e5f60aaa"] }),
      await createReviewAction({ contractId: fixtures.completed._id.toHexString(), rating: "5", comment: "" }),
      await createReportAction({ targetType: "USER", targetId: freelancer._id.toHexString(), reason: "SPAM", details: "" }),
    ];
    for (const result of results) expect(result).toMatchObject(MEMBERSHIP_REQUIRED);
    expect(await snapshot()).toBe(before);
    expect(getRevalidatedPaths()).toEqual([]);
  });
});

describe.each(WITHOUT_ACCESS)("a freelancer whose membership is %s", (membership) => {
  it("can't answer offers, deliver work, confirm payments, review, dispute or report", async () => {
    const freelancer = await signedIn("FREELANCER", membership);
    const client = await createClientUser();
    const fixtures = await contractsBetween(client._id, freelancer.id);
    const before = await snapshot();

    const results = [
      await acceptOfferAction({ contractId: fixtures.offer._id.toHexString() }),
      await declineOfferAction({ contractId: fixtures.offer._id.toHexString(), reason: "The timeline does not work." }),
      await startMilestoneAction({ milestoneId: fixtures.pending._id.toHexString() }),
      await submitMilestoneAction({ milestoneId: fixtures.inProgress._id.toHexString(), note: "Done.", links: "", fileIds: [] }),
      await confirmPaymentAction({ milestoneId: fixtures.recorded._id.toHexString() }),
      await cancelContractAction({ contractId: fixtures.active._id.toHexString(), reason: "I can't continue with this project." }),
      await openDisputeAction({ contractId: fixtures.active._id.toHexString(), reason: "NON_PAYMENT", description: DESCRIPTION, evidence: [] }),
      await addDisputeEvidenceAction({ disputeId: fixtures.dispute._id.toHexString(), evidence: ["64b7f0c2a1b2c3d4e5f60aaa"] }),
      await createReviewAction({ contractId: fixtures.completed._id.toHexString(), rating: 4, comment: "Good client." }),
      await createReportAction({ targetType: "JOB", targetId: fixtures.job._id.toHexString(), reason: "SCAM", details: "" }),
    ];
    for (const result of results) expect(result).toMatchObject(MEMBERSHIP_REQUIRED);
    expect(await snapshot()).toBe(before);
    expect(getRevalidatedPaths()).toEqual([]);
  });
});

describe("members", () => {
  it("send an offer through the action with rupee amounts", async () => {
    const client = await signedIn("CLIENT", "active");
    const job = await createJob({ client: client.id });
    const proposal = await createProposal({ job: job._id });
    const result = await createContractAction(contractForm(proposal._id.toHexString()));
    expect(result).toMatchObject({ ok: true, message: "Contract offer sent." });
    const contract = await ContractModel.findOne({ proposal: proposal._id }).orFail().lean();
    expect(contract.amount).toBe(3_000_000);
    expect(getRevalidatedPaths()).toContain("/client/contracts");
  });

  it("get field errors when the milestones do not add up", async () => {
    const client = await signedIn("CLIENT", "active");
    const job = await createJob({ client: client.id });
    const proposal = await createProposal({ job: job._id });
    const result = await createContractAction(contractForm(proposal._id.toHexString(), { amount: "31000" }));
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    if (!result.ok) expect(result.error.fieldErrors).toHaveProperty("milestones");
    expect(await ContractModel.countDocuments()).toBe(0);
  });
});
