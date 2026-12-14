import { describe, expect, it } from "vitest";
import { CategoryModel } from "@/server/models/category";
import { ConversationModel } from "@/server/models/conversation";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { InvoiceModel } from "@/server/models/invoice";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { ProposalModel } from "@/server/models/proposal";
import { ReviewModel } from "@/server/models/review";
import { SavedJobModel } from "@/server/models/saved-job";
import { SkillModel } from "@/server/models/skill";
import { TransactionModel } from "@/server/models/transaction";
import { WebhookEventModel } from "@/server/models/webhook-event";
import {
  createCategory,
  createContract,
  createConversation,
  createFreelancerProfile,
  createFreelancerUser,
  createInvoice,
  createJob,
  createJobInvitation,
  createProposal,
  createReview,
  createSavedJob,
  createSkill,
  createTransaction,
  createWebhookEvent,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

setupTestDatabase();

async function expectDuplicateKey(write: Promise<unknown>): Promise<void> {
  expect(await catchError(write)).toMatchObject({ code: 11000 });
}

describe("unique indexes", () => {
  it("job slugs are unique", async () => {
    const job = await createJob();
    await expectDuplicateKey(createJob({ slug: job.slug }));
    expect(await JobModel.countDocuments({ slug: job.slug })).toBe(1);
  });

  it("a freelancer sends one proposal per job", async () => {
    const proposal = await createProposal();
    await expectDuplicateKey(createProposal({ job: proposal.job, freelancer: proposal.freelancer }));
    await expect(createProposal({ job: proposal.job })).resolves.toBeDefined();
    expect(await ProposalModel.countDocuments({ job: proposal.job })).toBe(2);
  });

  it("a user saves a job once", async () => {
    const saved = await createSavedJob();
    await expectDuplicateKey(createSavedJob({ user: saved.user, job: saved.job }));
    expect(await SavedJobModel.countDocuments({ user: saved.user })).toBe(1);
  });

  it("each party reviews a contract once", async () => {
    const contract = await createContract({ status: "COMPLETED", completedAt: new Date() });
    await createReview({ contract: contract._id });
    await expectDuplicateKey(createReview({ contract: contract._id }));
    await expect(createReview({ contract: contract._id, reviewer: contract.freelancer })).resolves.toMatchObject({
      direction: "FREELANCER_TO_CLIENT",
    });
    expect(await ReviewModel.countDocuments({ contract: contract._id })).toBe(2);
  });

  it("invoice numbers are unique, and a transaction has one invoice", async () => {
    const invoice = await createInvoice();
    await expectDuplicateKey(createInvoice({ number: invoice.number }));
    await expectDuplicateKey(createInvoice({ transaction: invoice.transaction }));
    expect(await InvoiceModel.countDocuments()).toBe(1);
  });

  it("a freelancer is invited to a job once", async () => {
    const invitation = await createJobInvitation();
    await expectDuplicateKey(createJobInvitation({ job: invitation.job, freelancer: invitation.freelancer }));
    expect(await JobInvitationModel.countDocuments()).toBe(1);
  });

  it("conversation participant keys are unique", async () => {
    const conversation = await createConversation();
    await expectDuplicateKey(createConversation({ participants: conversation.participants }));
    expect(await ConversationModel.countDocuments()).toBe(1);
  });

  it("category and skill slugs are unique", async () => {
    const category = await createCategory();
    await expectDuplicateKey(createCategory({ slug: category.slug }));
    const skill = await createSkill({ category: category._id });
    await expectDuplicateKey(createSkill({ slug: skill.slug }));
    expect(await CategoryModel.countDocuments({ slug: category.slug })).toBe(1);
    expect(await SkillModel.countDocuments({ slug: skill.slug })).toBe(1);
  });

  it("a user has one freelancer profile", async () => {
    const user = await createFreelancerUser();
    await createFreelancerProfile({ user: user._id });
    await expectDuplicateKey(createFreelancerProfile({ user: user._id }));
    expect(await FreelancerProfileModel.countDocuments({ user: user._id })).toBe(1);
  });

  it("webhook event ids are unique (idempotent processing)", async () => {
    const event = await createWebhookEvent();
    await expectDuplicateKey(createWebhookEvent({ eventId: event.eventId }));
    expect(await WebhookEventModel.countDocuments()).toBe(1);
  });

  it("Razorpay ids are unique when present and may be absent on many transactions", async () => {
    const paid = await createTransaction();
    await expectDuplicateKey(createTransaction({ razorpayPaymentId: paid.razorpayPaymentId }));
    await expectDuplicateKey(createTransaction({ razorpayOrderId: paid.razorpayOrderId }));
    await createTransaction({ provider: "OFF_PLATFORM", environment: "NONE", status: "RECORDED", razorpayOrderId: null, razorpayPaymentId: null });
    await createTransaction({ provider: "OFF_PLATFORM", environment: "NONE", status: "RECORDED", razorpayOrderId: null, razorpayPaymentId: null });
    expect(await TransactionModel.countDocuments({ provider: "OFF_PLATFORM" })).toBe(2);
  });
});
