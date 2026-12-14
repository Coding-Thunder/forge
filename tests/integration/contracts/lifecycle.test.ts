import { describe, expect, it, vi } from "vitest";
import { ensureConversation, postSystemMessage } from "@/server/services/messaging/service";
import { createReviewSchema } from "@/lib/validation/reviews";
import { submitMilestoneSchema } from "@/lib/validation/milestones";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { FileModel } from "@/server/models/file";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel } from "@/server/models/job";
import { MilestoneModel } from "@/server/models/milestone";
import { ProposalModel } from "@/server/models/proposal";
import { ReviewModel } from "@/server/models/review";
import { TransactionModel } from "@/server/models/transaction";
import { getContractWorkspace, listContracts } from "@/server/services/contracts/read";
import { acceptOffer, completeContract } from "@/server/services/contracts/service";
import {
  approveMilestone,
  confirmPaymentReceived,
  recordOffPlatformPayment,
  requestChanges,
  startMilestone,
  submitMilestone,
} from "@/server/services/milestones/service";
import { createReview } from "@/server/services/reviews/service";
import { createPlatformSettings } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { auditEntries, notificationsOf, offerSetup, uploadedFile } from "./helpers";

// Messaging (F6) is another slice; contracts only need its §22 functions.
vi.mock("@/server/services/messaging/service", () => ({
  ensureConversation: vi.fn(async () => ({ conversationId: "64b7f0c2a1b2c3d4e5f60799" })),
  postSystemMessage: vi.fn(async () => undefined),
}));

setupTestDatabase();

const PAGE = { page: 1, pageSize: 20 };

describe("contract lifecycle", () => {
  it("runs from offer to completion and both reviews", async () => {
    await createPlatformSettings({ features: { milestonePaymentsMode: "OFF_PLATFORM" } });
    const setup = await offerSetup();
    const { client, freelancer, job, proposal, contractId } = setup;
    const [firstId, secondId] = setup.milestoneIds;
    if (!firstId || !secondId) throw new Error("expected two milestones");

    // Offer -------------------------------------------------------------------------------
    const offer = await ContractModel.findById(contractId).orFail().lean();
    expect(offer).toMatchObject({
      status: "PENDING_ACCEPTANCE",
      type: "FIXED",
      amount: 3_000_000,
      paymentMode: "OFF_PLATFORM",
      title: "Marketing site rebuild",
      isDemo: false,
    });
    expect(offer.client.equals(client.user._id)).toBe(true);
    expect(offer.freelancer.equals(freelancer.user._id)).toBe(true);
    const planned = await MilestoneModel.find({ contract: contractId }).sort({ order: 1 }).lean();
    expect(planned.map((milestone) => [milestone.amount, milestone.status, milestone.payment.status])).toEqual([
      [1_200_000, "PENDING", "UNPAID"],
      [1_800_000, "PENDING", "UNPAID"],
    ]);
    const accepted = await ProposalModel.findById(proposal._id).orFail().lean();
    expect(accepted.status).toBe("ACCEPTED");
    expect(accepted.contract?.toHexString()).toBe(contractId);
    expect(await notificationsOf(freelancer.user._id, "CONTRACT_OFFERED")).toHaveLength(1);
    expect(vi.mocked(ensureConversation)).toHaveBeenCalledWith({
      participantIds: [client.id, freelancer.id],
      context: { type: "CONTRACT", contractId, jobId: job._id.toHexString(), proposalId: proposal._id.toHexString() },
      isDemo: false,
    });
    expect(vi.mocked(postSystemMessage)).toHaveBeenCalledTimes(1);

    const offers = await listContracts(freelancer.actor, { tab: "offers", params: PAGE });
    expect(offers.counts).toEqual({ offers: 1, active: 0, completed: 0, closed: 0 });
    expect(offers.items[0]).toMatchObject({ id: contractId, nextAction: "Accept or decline the offer" });

    // Acceptance ------------------------------------------------------------------------------
    await acceptOffer(freelancer.actor, contractId);
    const active = await ContractModel.findById(contractId).orFail().lean();
    expect(active.status).toBe("ACTIVE");
    expect(active.acceptedAt).toBeInstanceOf(Date);
    expect((await JobModel.findById(job._id).orFail().lean()).hiredCount).toBe(1);
    expect((await ClientProfileModel.findOne({ user: client.user._id }).orFail().lean()).hires).toBe(1);
    expect(await notificationsOf(client.user._id, "CONTRACT_ACCEPTED")).toHaveLength(1);

    // First milestone: start, submit, changes, resubmit, approve --------------------------------
    await startMilestone(freelancer.actor, firstId);
    const deliverable = await uploadedFile(freelancer.user._id, "DELIVERABLE", "homepage.pdf");
    await submitMilestone(
      freelancer.actor,
      submitMilestoneSchema.parse({
        milestoneId: firstId,
        note: "Wireframes for every page, plus the content plan.",
        links: "https://example.com/wireframes\n\nhttps://example.com/content-plan",
        fileIds: [deliverable._id.toHexString()],
      }),
    );
    const submitted = await MilestoneModel.findById(firstId).orFail().lean();
    expect(submitted.status).toBe("SUBMITTED");
    expect(submitted.submission?.links).toEqual(["https://example.com/wireframes", "https://example.com/content-plan"]);
    expect(submitted.submission?.files.map((file) => file.name)).toEqual(["homepage.pdf"]);
    const attached = await FileModel.findById(deliverable._id).orFail().lean();
    expect(attached.contexts.map((context) => context.type).sort()).toEqual(["CONTRACT", "MILESTONE"]);
    expect(await notificationsOf(client.user._id, "MILESTONE_SUBMITTED")).toHaveLength(1);

    const clientView = await getContractWorkspace(client.actor, contractId);
    expect(clientView.viewerParty).toBe("CLIENT");
    expect(clientView.can).toMatchObject({ complete: false, cancel: true, openDispute: true, addMilestone: true, review: false });

    await requestChanges(client.actor, { milestoneId: firstId, note: "Please add the pricing page to the wireframes." });
    const revised = await MilestoneModel.findById(firstId).orFail().lean();
    expect(revised.status).toBe("CHANGES_REQUESTED");
    expect(revised.revisions).toHaveLength(1);
    expect(await notificationsOf(freelancer.user._id, "MILESTONE_CHANGES_REQUESTED")).toHaveLength(1);

    await submitMilestone(
      freelancer.actor,
      submitMilestoneSchema.parse({ milestoneId: firstId, note: "Added the pricing page.", links: [], fileIds: [] }),
    );
    await approveMilestone(client.actor, { milestoneId: firstId, feedback: "Looks great." });
    const approved = await MilestoneModel.findById(firstId).orFail().lean();
    expect(approved.status).toBe("APPROVED");
    expect(approved.approval?.feedback).toBe("Looks great.");
    expect(approved.approval?.by.equals(client.user._id)).toBe(true);

    // Payment recorded outside FORGE, then confirmed --------------------------------------------
    await recordOffPlatformPayment(client.actor, { milestoneId: firstId, reference: "UPI 4521" });
    const recorded = await MilestoneModel.findById(firstId).orFail().lean();
    expect(recorded.payment).toMatchObject({ status: "RECORDED_OFF_PLATFORM", reference: "UPI 4521" });
    const record = await TransactionModel.findById(recorded.payment.transaction).orFail().lean();
    expect(record).toMatchObject({
      kind: "MILESTONE_OFF_PLATFORM_RECORD",
      status: "RECORDED",
      provider: "OFF_PLATFORM",
      environment: "NONE",
      amount: 1_200_000,
      notes: "UPI 4521",
      isDemo: false,
    });
    expect(record.user.equals(client.user._id)).toBe(true);
    expect(record.counterparty?.equals(freelancer.user._id)).toBe(true);
    expect(record.refs.milestone?.toHexString()).toBe(firstId);
    const [recordedNotice] = await notificationsOf(freelancer.user._id, "PAYMENT_RECORDED");
    expect(recordedNotice?.title).toBe("Payment recorded as paid outside FORGE");
    expect(recordedNotice?.body).not.toMatch(/paid through FORGE/i);
    expect(await auditEntries("milestone.payment_recorded")).toHaveLength(1);

    const freelancerView = await getContractWorkspace(freelancer.actor, contractId);
    expect(freelancerView.totals).toMatchObject({ planned: 3_000_000, approved: 1_200_000, settled: 1_200_000, approvedUnpaid: 0 });

    await confirmPaymentReceived(freelancer.actor, firstId);
    const confirmed = await MilestoneModel.findById(firstId).orFail().lean();
    expect(confirmed.payment.status).toBe("CONFIRMED_OFF_PLATFORM");
    expect(confirmed.payment.confirmedAt).toBeInstanceOf(Date);
    expect(await notificationsOf(client.user._id, "PAYMENT_CONFIRMED")).toHaveLength(1);
    expect(await auditEntries("milestone.payment_confirmed")).toHaveLength(1);

    // Second milestone -------------------------------------------------------------------------
    await startMilestone(freelancer.actor, secondId);
    await submitMilestone(
      freelancer.actor,
      submitMilestoneSchema.parse({ milestoneId: secondId, note: "The site is live.", links: "https://example.com", fileIds: [] }),
    );
    await approveMilestone(client.actor, { milestoneId: secondId, feedback: null });
    expect((await getContractWorkspace(client.actor, contractId)).can.complete).toBe(true);

    // Completion -----------------------------------------------------------------------------------
    await completeContract(client.actor, contractId);
    const completed = await ContractModel.findById(contractId).orFail().lean();
    expect(completed.status).toBe("COMPLETED");
    expect(completed.completedAt).toBeInstanceOf(Date);
    expect(completed.reviewsEnabledAt).toBeInstanceOf(Date);
    expect(completed.statusHistory.map((entry) => entry.status)).toEqual(["PENDING_ACCEPTANCE", "ACTIVE", "COMPLETED"]);
    expect((await FreelancerProfileModel.findOne({ user: freelancer.user._id }).orFail().lean()).jobsCompleted).toBe(1);
    expect(await notificationsOf(freelancer.user._id, "CONTRACT_COMPLETED")).toHaveLength(1);
    expect(await notificationsOf(client.user._id, "CONTRACT_COMPLETED")).toHaveLength(1);

    const done = await listContracts(client.actor, { tab: "completed", params: PAGE });
    expect(done.counts).toEqual({ offers: 0, active: 0, completed: 1, closed: 0 });
    expect(done.items[0]).toMatchObject({ nextAction: "Settle 1 approved milestone", progress: { total: 2, approved: 2 } });

    // Reviews ------------------------------------------------------------------------------------
    expect((await getContractWorkspace(freelancer.actor, contractId)).can.review).toBe(true);
    await createReview(client.actor, createReviewSchema.parse({ contractId, rating: "5", comment: "Fast and careful." }));
    await createReview(freelancer.actor, createReviewSchema.parse({ contractId, rating: 4, comment: "" }));
    const reviews = await ReviewModel.find({ contract: contractId }).sort({ createdAt: 1 }).lean();
    expect(reviews.map((review) => [review.direction, review.rating])).toEqual([
      ["CLIENT_TO_FREELANCER", 5],
      ["FREELANCER_TO_CLIENT", 4],
    ]);
    const freelancerProfile = await FreelancerProfileModel.findOne({ user: freelancer.user._id }).orFail().lean();
    expect(freelancerProfile).toMatchObject({ ratingAvg: 5, ratingCount: 1 });
    const clientProfile = await ClientProfileModel.findOne({ user: client.user._id }).orFail().lean();
    expect(clientProfile).toMatchObject({ ratingAvg: 4, ratingCount: 1 });
    expect(await notificationsOf(freelancer.user._id, "REVIEW_RECEIVED")).toHaveLength(1);
    expect(await notificationsOf(client.user._id, "REVIEW_RECEIVED")).toHaveLength(1);

    const finalView = await getContractWorkspace(client.actor, contractId);
    expect(finalView.reviews.mine?.rating).toBe(5);
    expect(finalView.reviews.theirs?.rating).toBe(4);
    expect(finalView.can.review).toBe(false);
  });

  it("copies the Razorpay payment mode from the settings when the offer is made", async () => {
    await createPlatformSettings({ features: { milestonePaymentsMode: "RAZORPAY" } });
    const { contractId } = await offerSetup();
    expect((await ContractModel.findById(contractId).orFail().lean()).paymentMode).toBe("RAZORPAY");

    await createPlatformSettings({ features: { milestonePaymentsMode: "OFF_PLATFORM" } });
    expect((await ContractModel.findById(contractId).orFail().lean()).paymentMode).toBe("RAZORPAY");
  });

  it("creates hourly contracts with the hourly rate as the amount and billing periods as milestones", async () => {
    const { contractId } = await offerSetup({ type: "HOURLY" });
    const contract = await ContractModel.findById(contractId).orFail().lean();
    expect(contract).toMatchObject({ type: "HOURLY", amount: 120_000 });
    const periods = await MilestoneModel.find({ contract: contractId }).sort({ order: 1 }).lean();
    expect(periods.map((milestone) => [milestone.title, milestone.amount])).toEqual([
      ["Week 1", 4_800_000],
      ["Week 2", 4_800_000],
    ]);
  });
});
