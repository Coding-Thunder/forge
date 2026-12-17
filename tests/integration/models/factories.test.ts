import { describe, expect, it } from "vitest";
import { isValidSlug } from "@/lib/slug";
import { NO_MEMBERSHIP } from "@/server/billing/entitlements";
import { ConversationModel } from "@/server/models/conversation";
import { JobModel } from "@/server/models/job";
import { ProposalModel } from "@/server/models/proposal";
import { SubscriptionModel } from "@/server/models/subscription";
import { UserModel } from "@/server/models/user";
import {
  actorFromUser,
  createActor,
  createAnnouncement,
  createClientProfile,
  createContactMessage,
  createContract,
  createConversation,
  createCounter,
  createDemoMetadata,
  createDispute,
  createFreelancerProfile,
  createInvoice,
  createJob,
  createJobInvitation,
  createMessage,
  createMilestone,
  createPlatformSettings,
  createPortfolioProject,
  createProposal,
  createReport,
  createReview,
  createSavedJob,
  createSubscription,
  createTransaction,
  createUser,
  createWebhookEvent,
  createWithdrawal,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";

setupTestDatabase();

describe("user factories", () => {
  it("creates distinct, valid users with deterministic values", async () => {
    const first = await createUser();
    const second = await createUser({ role: "CLIENT", fullName: "Nisha Verma" });
    expect(first.email).not.toBe(second.email);
    expect(first.username).not.toBe(second.username);
    expect(first.email).toMatch(/^user\d+@forge\.test$/);
    expect(second).toMatchObject({ role: "CLIENT", fullName: "Nisha Verma", status: "ACTIVE", isDemo: false });
  });

  it("uses the reserved demo domain for demo users", async () => {
    const demo = await createUser({ isDemo: true });
    expect(demo.email).toMatch(/@demo\.forge\.invalid$/);
  });

  it("builds an Actor the way requireActor would, with a paid membership by default", async () => {
    const { user, actor } = await createActor({ role: "CLIENT" });
    const subscription = await SubscriptionModel.findOne({ user: user._id }).orFail();
    expect(actor).toEqual({
      id: user._id.toHexString(),
      role: "CLIENT",
      fullName: user.fullName,
      username: user.username,
      email: user.email,
      emailVerified: true,
      emailVerificationAvailable: true,
      avatarUrl: null,
      status: "ACTIVE",
      isDemo: false,
      onboardingComplete: true,
      onboardingStep: 10,
      membership: {
        status: "ACTIVE",
        hasAccess: true,
        plan: "MONTHLY",
        source: "PAYMENT",
        subscriptionId: subscription._id.toHexString(),
        periodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
        cancelAtPeriodEnd: false,
        renewalDueSoon: false,
        pendingTransactionId: null,
      },
      supportView: null,
    });
    expect((await createActor({ membership: "none" })).actor.membership).toEqual(NO_MEMBERSHIP);
    expect((await createActor({ role: "ADMIN", username: null })).actor.membership).toMatchObject({ status: "STAFF", hasAccess: true });
    expect((await createActor({ isDemo: true })).actor.membership).toMatchObject({ status: "DEMO", hasAccess: true });
    expect(await SubscriptionModel.countDocuments()).toBe(1);
  });

  it("treats admins as onboarded and users without a role as not", async () => {
    const admin = await createUser({ role: "ADMIN", username: null, onboarding: { step: 1, completedAt: null } });
    expect(actorFromUser(admin).onboardingComplete).toBe(true);
    const newcomer = await createUser({ role: null, onboarding: { step: 1, completedAt: null } });
    expect(actorFromUser(newcomer).onboardingComplete).toBe(false);
  });
});

describe("marketplace factories", () => {
  it("creates a job with its client, category and skill", async () => {
    const job = await createJob();
    expect(isValidSlug(job.slug)).toBe(true);
    expect(job.status).toBe("OPEN");
    expect(job.skills).toHaveLength(1);
    expect(await UserModel.findById(job.client).lean()).toMatchObject({ role: "CLIENT" });
  });

  it("creates proposals that follow their job", async () => {
    const job = await createJob({ budgetType: "HOURLY", budgetMin: 50_000, budgetMax: 150_000 });
    const proposal = await createProposal({ job: job._id });
    expect(proposal.client.equals(job.client)).toBe(true);
    expect(proposal.bidType).toBe("HOURLY");
    expect(proposal.statusHistory[0]?.status).toBe("SUBMITTED");
    expect(await ProposalModel.countDocuments({ job: job._id })).toBe(1);
  });

  it("creates the rest of the marketplace documents", async () => {
    await expect(createFreelancerProfile()).resolves.toMatchObject({ visibility: "PUBLIC" });
    await expect(createClientProfile()).resolves.toMatchObject({ companySize: "2_10" });
    await expect(createPortfolioProject()).resolves.toMatchObject({ images: [] });
    await expect(createJobInvitation()).resolves.toMatchObject({ status: "PENDING" });
    await expect(createSavedJob()).resolves.toBeDefined();
  });

  it("keeps demo data in the demo realm", async () => {
    const proposal = await createProposal({ isDemo: true });
    const job = await JobModel.findById(proposal.job).lean();
    expect(job?.isDemo).toBe(true);
    expect((await UserModel.findById(proposal.freelancer).lean())?.isDemo).toBe(true);
  });
});

describe("delivery, messaging, billing and platform factories", () => {
  it("creates a working contract chain", async () => {
    const contract = await createContract();
    expect(contract).toMatchObject({ status: "ACTIVE", paymentMode: "OFF_PLATFORM" });
    await expect(createMilestone({ contract: contract._id })).resolves.toMatchObject({ payment: { status: "UNPAID" } });
    await expect(createReview()).resolves.toMatchObject({ direction: "CLIENT_TO_FREELANCER", rating: 5 });
    await expect(createDispute()).resolves.toMatchObject({ status: "OPEN" });
    await expect(createReport()).resolves.toMatchObject({ targetType: "JOB", status: "OPEN" });
  });

  it("creates conversations and messages", async () => {
    const conversation = await createConversation();
    expect(conversation.participants).toHaveLength(2);
    const message = await createMessage({ conversation: conversation._id });
    expect(message.sender?.equals(conversation.participants[0])).toBe(true);
    expect(await ConversationModel.countDocuments()).toBe(1);
  });

  it("creates billing documents", async () => {
    const invoice = await createInvoice();
    expect(invoice.number).toMatch(/^FORGE-\d{4}-\d{6}$/);
    expect(invoice.total).toBe(invoice.subtotal + invoice.tax);
    await expect(createTransaction({ status: "FAILED", capturedAt: null })).resolves.toMatchObject({ status: "FAILED" });
    await expect(createSubscription()).resolves.toMatchObject({
      status: "ACTIVE",
      plan: "MONTHLY",
      source: "PAYMENT",
      environment: "TEST",
    });
    await expect(createWithdrawal()).resolves.toMatchObject({ status: "REQUESTED", method: "UPI" });
    await expect(createWebhookEvent()).resolves.toMatchObject({ status: "PROCESSED" });
  });

  it("creates platform documents", async () => {
    await expect(createPlatformSettings({ pricing: { monthly: 10900 } })).resolves.toMatchObject({
      pricing: { monthly: 10900, annual: 79900 },
    });
    await expect(createAnnouncement()).resolves.toMatchObject({ isActive: true });
    await expect(createDemoMetadata()).resolves.toMatchObject({ status: "COMPLETE" });
    await expect(createContactMessage()).resolves.toMatchObject({ status: "NEW" });
    await expect(createCounter("invoice-2031", 7)).resolves.toMatchObject({ seq: 7 });
  });
});
