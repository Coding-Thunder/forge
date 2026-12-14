import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";
import { addMilestoneSchema, submitMilestoneSchema, updateMilestoneSchema } from "@/lib/validation/milestones";
import { ConflictError, ForbiddenError, ValidationError } from "@/server/errors";
import { ContractModel } from "@/server/models/contract";
import { MilestoneModel } from "@/server/models/milestone";
import { TransactionModel } from "@/server/models/transaction";
import { markMilestonePaidOnPlatform } from "@/server/services/contracts/service";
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
import { createPlatformSettings } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { activeSetup, notificationsOf, offerSetup, uploadedFile, type OfferSetup } from "./helpers";

vi.mock("@/server/services/messaging/service", () => ({
  ensureConversation: vi.fn(async () => ({ conversationId: "64b7f0c2a1b2c3d4e5f60799" })),
  postSystemMessage: vi.fn(async () => undefined),
}));

setupTestDatabase();

function firstMilestone(setup: OfferSetup): string {
  const [id] = setup.milestoneIds;
  if (!id) throw new Error("expected a milestone");
  return id;
}

async function submitted(setup: OfferSetup, milestoneId = firstMilestone(setup)): Promise<string> {
  await startMilestone(setup.freelancer.actor, milestoneId);
  await submitMilestone(
    setup.freelancer.actor,
    submitMilestoneSchema.parse({ milestoneId, note: "Done, see the link.", links: "https://example.com/build", fileIds: [] }),
  );
  return milestoneId;
}

async function approved(setup: OfferSetup, milestoneId = firstMilestone(setup)): Promise<string> {
  await submitted(setup, milestoneId);
  await approveMilestone(setup.client.actor, { milestoneId, feedback: null });
  return milestoneId;
}

async function contractAmount(contractId: string): Promise<number> {
  return (await ContractModel.findById(contractId).orFail().lean()).amount;
}

describe("milestone work", () => {
  it("refuses transitions from the wrong state", async () => {
    const setup = await activeSetup();
    const milestoneId = firstMilestone(setup);
    const { client, freelancer } = setup;
    const submit = submitMilestoneSchema.parse({ milestoneId, note: "Done.", links: [], fileIds: [] });

    expect(await catchError(submitMilestone(freelancer.actor, submit))).toBeInstanceOf(ConflictError);
    expect(await catchError(approveMilestone(client.actor, { milestoneId, feedback: null }))).toBeInstanceOf(ConflictError);
    expect(await catchError(requestChanges(client.actor, { milestoneId, note: "Please redo the header." }))).toBeInstanceOf(
      ConflictError,
    );
    await startMilestone(freelancer.actor, milestoneId);
    expect(await catchError(startMilestone(freelancer.actor, milestoneId))).toBeInstanceOf(ConflictError);
    expect(await catchError(cancelMilestone(client.actor, milestoneId))).toBeInstanceOf(ConflictError);
    expect((await MilestoneModel.findById(milestoneId).orFail().lean()).status).toBe("IN_PROGRESS");
  });

  it("keeps each side to its own actions", async () => {
    const setup = await activeSetup();
    const milestoneId = firstMilestone(setup);
    expect(await catchError(startMilestone(setup.client.actor, milestoneId))).toBeInstanceOf(ForbiddenError);
    await startMilestone(setup.freelancer.actor, milestoneId);
    await submitMilestone(
      setup.freelancer.actor,
      submitMilestoneSchema.parse({ milestoneId, note: "Done.", links: [], fileIds: [] }),
    );
    expect(await catchError(approveMilestone(setup.freelancer.actor, { milestoneId, feedback: null }))).toBeInstanceOf(ForbiddenError);
    expect(
      await catchError(addMilestone(setup.freelancer.actor, addMilestoneSchema.parse({ contractId: setup.contractId, title: "Extra", amount: "100" }))),
    ).toBeInstanceOf(ForbiddenError);
  });

  it("needs an accepted contract", async () => {
    const setup = await offerSetup();
    const error = await catchError(startMilestone(setup.freelancer.actor, firstMilestone(setup)));
    expect(error).toBeInstanceOf(ConflictError);
  });

  it("lets only one of two simultaneous reviews of a submission win", async () => {
    const setup = await activeSetup();
    const milestoneId = await submitted(setup);
    const results = await Promise.allSettled([
      approveMilestone(setup.client.actor, { milestoneId, feedback: null }),
      requestChanges(setup.client.actor, { milestoneId, note: "Please adjust the colours." }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect(rejected?.status === "rejected" ? rejected.reason : null).toBeInstanceOf(ConflictError);
  });

  it("accepts only the freelancer's own deliverable uploads", async () => {
    const setup = await activeSetup();
    const milestoneId = firstMilestone(setup);
    await startMilestone(setup.freelancer.actor, milestoneId);
    const someoneElses = await uploadedFile(setup.client.user._id, "DELIVERABLE");
    const wrongPurpose = await uploadedFile(setup.freelancer.user._id, "PROPOSAL_ATTACHMENT");
    for (const file of [someoneElses, wrongPurpose]) {
      const error = await catchError(
        submitMilestone(
          setup.freelancer.actor,
          submitMilestoneSchema.parse({ milestoneId, note: "Done.", links: [], fileIds: [file._id.toHexString()] }),
        ),
      );
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).fieldErrors).toHaveProperty("fileIds");
    }
    expect((await MilestoneModel.findById(milestoneId).orFail().lean()).status).toBe("IN_PROGRESS");
  });
});

describe("planning milestones", () => {
  it("keeps a fixed-price amount equal to the milestones that are not cancelled", async () => {
    const setup = await activeSetup();
    const { client, contractId } = setup;
    const [firstId, secondId] = setup.milestoneIds;
    if (!firstId || !secondId) throw new Error("expected two milestones");

    const { milestoneId: thirdId } = await addMilestone(
      client.actor,
      addMilestoneSchema.parse({ contractId, title: "Analytics setup", amount: "5000.50", dueDate: "2027-01-31" }),
    );
    expect(await contractAmount(contractId)).toBe(3_500_050);
    const third = await MilestoneModel.findById(thirdId).orFail().lean();
    expect(third).toMatchObject({ order: 2, status: "PENDING", amount: 500_050, payment: { status: "UNPAID" } });
    expect(await notificationsOf(setup.freelancer.user._id, "SYSTEM")).toHaveLength(1);

    await updateMilestone(
      client.actor,
      updateMilestoneSchema.parse({ milestoneId: thirdId, title: "Analytics and reports", amount: "6000", description: "" }),
    );
    expect(await contractAmount(contractId)).toBe(3_600_000);

    await cancelMilestone(client.actor, thirdId);
    expect(await contractAmount(contractId)).toBe(3_000_000);
    expect((await MilestoneModel.findById(thirdId).orFail().lean()).status).toBe("CANCELLED");

    await cancelMilestone(client.actor, secondId);
    expect(await contractAmount(contractId)).toBe(1_200_000);
    expect(await catchError(cancelMilestone(client.actor, firstId))).toBeInstanceOf(ConflictError);
    expect(await contractAmount(contractId)).toBe(1_200_000);
    expect((await MilestoneModel.findById(firstId).orFail().lean()).status).toBe("PENDING");
  });

  it("leaves an hourly rate alone when billing periods change", async () => {
    const setup = await activeSetup({ type: "HOURLY" });
    await addMilestone(setup.client.actor, addMilestoneSchema.parse({ contractId: setup.contractId, title: "Week 3", amount: "48000" }));
    expect(await contractAmount(setup.contractId)).toBe(120_000);
  });

  it("only edits milestones that have not started", async () => {
    const setup = await activeSetup();
    const milestoneId = firstMilestone(setup);
    await startMilestone(setup.freelancer.actor, milestoneId);
    const error = await catchError(
      updateMilestone(setup.client.actor, updateMilestoneSchema.parse({ milestoneId, title: "New title", amount: "1" })),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect(await contractAmount(setup.contractId)).toBe(3_000_000);
  });

  it("caps a contract at 20 milestones", async () => {
    const milestones = Array.from({ length: 20 }, (_, index) => ({ title: `Part ${index + 1}`, amount: "1500" }));
    const setup = await activeSetup({ form: { amount: "30000", milestones } });
    const error = await catchError(
      addMilestone(setup.client.actor, addMilestoneSchema.parse({ contractId: setup.contractId, title: "One more", amount: "100" })),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(await MilestoneModel.countDocuments({ contract: setup.contractId })).toBe(20);
  });

  it("does not lose milestones to simultaneous additions", async () => {
    const setup = await activeSetup();
    const add = (title: string) =>
      addMilestone(setup.client.actor, addMilestoneSchema.parse({ contractId: setup.contractId, title, amount: "1000" }));
    const results = await Promise.allSettled([add("Extra A"), add("Extra B"), add("Extra C")]);
    const added = results.filter((result) => result.status === "fulfilled").length;
    const milestones = await MilestoneModel.find({ contract: setup.contractId, status: { $ne: "CANCELLED" } }).lean();
    expect(milestones).toHaveLength(2 + added);
    expect(new Set(milestones.map((milestone) => milestone.order)).size).toBe(milestones.length);
    expect(await contractAmount(setup.contractId)).toBe(milestones.reduce((total, milestone) => total + milestone.amount, 0));
  });
});

describe("payments", () => {
  it("records off-platform payments only for approved, unpaid milestones", async () => {
    await createPlatformSettings({ features: { milestonePaymentsMode: "OFF_PLATFORM" } });
    const setup = await activeSetup();
    const milestoneId = firstMilestone(setup);
    expect(await catchError(recordOffPlatformPayment(setup.client.actor, { milestoneId, reference: null }))).toBeInstanceOf(
      ConflictError,
    );
    await approved(setup, milestoneId);
    expect(await catchError(confirmPaymentReceived(setup.freelancer.actor, milestoneId))).toBeInstanceOf(ConflictError);
    expect(await catchError(recordOffPlatformPayment(setup.freelancer.actor, { milestoneId, reference: null }))).toBeInstanceOf(
      ForbiddenError,
    );

    const results = await Promise.allSettled([
      recordOffPlatformPayment(setup.client.actor, { milestoneId, reference: "NEFT 1" }),
      recordOffPlatformPayment(setup.client.actor, { milestoneId, reference: "NEFT 2" }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await TransactionModel.countDocuments({ "refs.milestone": milestoneId, kind: "MILESTONE_OFF_PLATFORM_RECORD" })).toBe(1);

    await confirmPaymentReceived(setup.freelancer.actor, milestoneId);
    expect(await catchError(confirmPaymentReceived(setup.freelancer.actor, milestoneId))).toBeInstanceOf(ConflictError);
  });

  it("still records payments for approved milestones after the contract is cancelled", async () => {
    const setup = await activeSetup();
    const milestoneId = await approved(setup);
    await ContractModel.updateOne({ _id: setup.contractId }, { $set: { status: "CANCELLED" } });
    await recordOffPlatformPayment(setup.client.actor, { milestoneId, reference: null });
    expect((await MilestoneModel.findById(milestoneId).orFail().lean()).payment.status).toBe("RECORDED_OFF_PLATFORM");
  });

  it("does not record payments by hand on Razorpay contracts", async () => {
    await createPlatformSettings({ features: { milestonePaymentsMode: "RAZORPAY" } });
    const setup = await activeSetup();
    const milestoneId = await approved(setup);
    expect(await catchError(recordOffPlatformPayment(setup.client.actor, { milestoneId, reference: null }))).toBeInstanceOf(
      ConflictError,
    );
    expect(await TransactionModel.countDocuments()).toBe(0);
  });

  it("marks a milestone paid through Razorpay idempotently", async () => {
    await createPlatformSettings({ features: { milestonePaymentsMode: "RAZORPAY" } });
    const setup = await activeSetup();
    const milestoneId = await approved(setup);
    const transactionId = new Types.ObjectId().toHexString();

    await markMilestonePaidOnPlatform(milestoneId, transactionId, null);
    const paid = await MilestoneModel.findById(milestoneId).orFail().lean();
    expect(paid.payment.status).toBe("PAID_ON_PLATFORM");
    expect(paid.payment.transaction?.toHexString()).toBe(transactionId);
    const recordedAt = paid.payment.recordedAt?.getTime();

    await markMilestonePaidOnPlatform(milestoneId, transactionId, null);
    const again = await MilestoneModel.findById(milestoneId).orFail().lean();
    expect(again.payment.recordedAt?.getTime()).toBe(recordedAt);

    // A different payment for an already paid milestone changes nothing (and does not throw).
    await markMilestonePaidOnPlatform(milestoneId, new Types.ObjectId().toHexString(), null);
    expect((await MilestoneModel.findById(milestoneId).orFail().lean()).payment.transaction?.toHexString()).toBe(transactionId);
  });
});
