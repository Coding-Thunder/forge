import mongoose from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { ConflictError, ValidationError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { InvoiceModel } from "@/server/models/invoice";
import { JobModel } from "@/server/models/job";
import { NotificationModel } from "@/server/models/notification";
import { SavedJobModel } from "@/server/models/saved-job";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import {
  generateAdditionalDemoData,
  getDemoDataOverview,
  prepareDemoSeed,
  resetDemoData,
  seedDemoData,
  verifyDemoData,
} from "@/server/seed";
import { countDemoDocuments, DEMO_COLLECTIONS } from "@/server/seed/collections";
import { createClientUser, createFreelancerUser, createJob, createSavedJob, createTransaction } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { insertTaxonomy, SMALL_SEED, TEST_ANCHOR } from "./helpers";

setupTestDatabase();

beforeEach(async () => {
  await insertTaxonomy();
});

function database(): mongoose.mongo.Db {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  return db;
}

async function demoJobTitles(limit: number): Promise<string[]> {
  const jobs = await JobModel.find({ isDemo: true }).sort({ _id: 1 }).limit(limit).select({ title: 1 }).lean();
  return jobs.map((job) => job.title);
}

describe("seedDemoData", () => {
  it("creates the requested quantities, labelled with the batch, and passes every integrity check", async () => {
    const report = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });

    expect(report).toMatchObject({
      kind: "SEED",
      seed: 20261211,
      anchorAt: TEST_ANCHOR.toISOString(),
      showcase: { freelancerEmail: "showcase.freelancer@demo.forge.invalid", clientEmail: "showcase.client@demo.forge.invalid" },
    });
    expect(report.counts).toMatchObject({
      users: SMALL_SEED.freelancers + SMALL_SEED.clients,
      freelancerProfiles: SMALL_SEED.freelancers,
      clientProfiles: SMALL_SEED.clients,
      jobs: SMALL_SEED.jobs,
      proposals: SMALL_SEED.proposals,
      contracts: SMALL_SEED.contracts,
      reviews: SMALL_SEED.reviews,
      messages: SMALL_SEED.messages,
      portfolioProjects: SMALL_SEED.portfolioProjects,
      notifications: SMALL_SEED.notifications,
    });

    const stored = await countDemoDocuments();
    for (const [name, count] of Object.entries(report.counts)) expect(stored[name] ?? 0, name).toBe(count);
    expect(report.total).toBe(Object.values(stored).reduce((sum, count) => sum + count, 0));
    for (const entry of DEMO_COLLECTIONS) {
      const unlabelled = await entry.model.collection.countDocuments({
        $or: [{ isDemo: { $ne: true } }, { demoBatchId: { $ne: report.batchId } }],
      });
      expect(unlabelled, entry.name).toBe(0);
    }

    const integrity = await verifyDemoData();
    expect(integrity.checks.filter((check) => !check.passed)).toEqual([]);
    expect(integrity.ok).toBe(true);
    expect(integrity.checks.length).toBeGreaterThanOrEqual(9);

    const batch = await DemoMetadataModel.findOne({ batchId: report.batchId }).lean();
    expect(batch).toMatchObject({ kind: "SEED", status: "COMPLETE", seed: 20261211, lock: null, progress: null });
    expect(batch?.counts).toEqual(report.counts);
    expect(await AuditLogModel.countDocuments({ action: "demo.seed", targetId: report.batchId })).toBe(1);
  });

  it("creates demo accounts that cannot sign in (except the two showcase accounts) and look like finished members", async () => {
    await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    expect(await UserModel.countDocuments({ isDemo: true })).toBe(SMALL_SEED.freelancers + SMALL_SEED.clients);
    const showcase = await UserModel.find({ isDemo: true, isShowcase: true }).lean();
    expect(showcase.map((user) => user.email).sort()).toEqual(["showcase.client@demo.forge.invalid", "showcase.freelancer@demo.forge.invalid"]);
    const users = await UserModel.find({ isDemo: true, isShowcase: { $ne: true } }).lean();
    expect(users).toHaveLength(SMALL_SEED.freelancers + SMALL_SEED.clients - 2);
    for (const user of users) {
      expect(user.email).toMatch(/^[a-z]+\.[a-z]+\.\d{4}@demo\.forge\.invalid$/);
      expect(user).toMatchObject({ avatar: null, emailVerified: true, status: "ACTIVE", isShowcase: false });
      expect(user.onboarding?.completedAt).toBeInstanceOf(Date);
      expect(user.createdAt.getTime()).toBeLessThanOrEqual(TEST_ANCHOR.getTime());
    }
    const accounts = await database()
      .collection("accounts")
      .countDocuments({ userId: { $in: [...users.map((user) => user._id), ...users.map((user) => user._id.toHexString())] } });
    expect(accounts).toBe(0);
    const emails = new Set(users.map((user) => user.email));
    expect(emails.size).toBe(users.length);
  });

  it("gives about 30% of demo members a demo membership with a demo payment record and never an invoice", async () => {
    await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    const members = SMALL_SEED.freelancers + SMALL_SEED.clients;
    const subscriptions = await SubscriptionModel.find({ isDemo: true }).lean();
    expect(subscriptions.length).toBeGreaterThanOrEqual(Math.floor(members * 0.2));
    expect(subscriptions.length).toBeLessThanOrEqual(Math.ceil(members * 0.4));
    for (const subscription of subscriptions) expect(subscription).toMatchObject({ source: "PAYMENT", environment: "NONE" });

    const payments = await TransactionModel.find({ isDemo: true, kind: "SUBSCRIPTION_PAYMENT" }).lean();
    expect(payments.length).toBeGreaterThanOrEqual(subscriptions.length);
    for (const payment of payments) {
      expect(payment).toMatchObject({ status: "CAPTURED", provider: "MANUAL", environment: "NONE", notes: "Demo record" });
      expect(subscriptions.some((subscription) => subscription._id.equals(payment.refs.subscription ?? undefined))).toBe(true);
    }
    const others = await TransactionModel.find({ isDemo: true, kind: { $ne: "SUBSCRIPTION_PAYMENT" } }).lean();
    for (const record of others) {
      expect(record).toMatchObject({ kind: "MILESTONE_OFF_PLATFORM_RECORD", provider: "OFF_PLATFORM", environment: "NONE", status: "RECORDED" });
    }
    expect(await InvoiceModel.countDocuments({})).toBe(0);
  });

  it("refuses to seed again while a complete seed exists", async () => {
    await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    await expect(seedDemoData({ ...SMALL_SEED })).rejects.toBeInstanceOf(ConflictError);
    await expect(prepareDemoSeed({ ...SMALL_SEED })).rejects.toThrow(/already seeded/);
    expect(await DemoMetadataModel.countDocuments({})).toBe(1);
  });

  it("rejects quantities that cannot be coherent before writing anything", async () => {
    await expect(seedDemoData({ ...SMALL_SEED, jobs: 10, contracts: 20 })).rejects.toBeInstanceOf(ValidationError);
    await expect(seedDemoData({ ...SMALL_SEED, clients: 0 })).rejects.toBeInstanceOf(ValidationError);
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);
    expect(await UserModel.countDocuments({})).toBe(0);
  });

  it("produces the same content from the same seed after a reset, and different content from another seed", async () => {
    const first = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    const firstTitles = await demoJobTitles(5);
    const firstEmails = (await UserModel.find({ isDemo: true }).sort({ _id: 1 }).select({ email: 1 }).lean()).map((user) => user.email);
    const firstHeadlines = (await FreelancerProfileModel.find({ isDemo: true }).sort({ _id: 1 }).select({ headline: 1 }).lean()).map(
      (profile) => profile.headline,
    );

    await resetDemoData({ confirm: true });
    const second = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    expect(second.batchId).not.toBe(first.batchId);
    expect(second.sampleJobTitles).toEqual(first.sampleJobTitles);
    expect(await demoJobTitles(5)).toEqual(firstTitles);
    expect((await UserModel.find({ isDemo: true }).sort({ _id: 1 }).select({ email: 1 }).lean()).map((user) => user.email)).toEqual(firstEmails);
    expect(
      (await FreelancerProfileModel.find({ isDemo: true }).sort({ _id: 1 }).select({ headline: 1 }).lean()).map((profile) => profile.headline),
    ).toEqual(firstHeadlines);
    expect(second.counts).toEqual(first.counts);

    await resetDemoData({ confirm: true });
    const other = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR, seed: 7 });
    expect(other.sampleJobTitles).not.toEqual(first.sampleJobTitles);
  });
});

describe("resetDemoData", () => {
  it("requires an explicit confirmation", async () => {
    await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    const unconfirmed = { confirm: false } as unknown as { confirm: true };
    await expect(resetDemoData(unconfirmed)).rejects.toBeInstanceOf(ValidationError);
    expect(await JobModel.countDocuments({ isDemo: true })).toBe(SMALL_SEED.jobs);
  });

  it("removes only demo records and real users' references to them", async () => {
    const realFreelancer = await createFreelancerUser();
    const realClient = await createClientUser();
    const realJob = await createJob({ client: realClient._id });
    const realTransaction = await createTransaction({ user: realClient._id });
    const realSavedJob = await createSavedJob({ user: realFreelancer._id, job: realJob._id });
    const realCounts = {
      users: await UserModel.countDocuments({ isDemo: { $ne: true } }),
      jobs: await JobModel.countDocuments({ isDemo: { $ne: true } }),
      transactions: await TransactionModel.countDocuments({ isDemo: { $ne: true } }),
      subscriptions: await SubscriptionModel.countDocuments({ isDemo: { $ne: true } }),
    };

    const seeded = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    const demoJob = await JobModel.findOne({ isDemo: true, status: "OPEN" }).lean();
    if (!demoJob) throw new Error("the seed has no open demo job");
    const savedDemoJob = await SavedJobModel.create({ user: realFreelancer._id, job: demoJob._id, isDemo: false });
    const aboutDemoJob = await NotificationModel.create({
      user: realFreelancer._id,
      type: "INVITATION_RECEIVED",
      title: "Invitation",
      body: "You were invited to a job.",
      link: `/jobs/${demoJob.slug}`,
      data: { jobId: demoJob._id.toHexString() },
      isDemo: false,
    });
    const unrelated = await NotificationModel.create({
      user: realFreelancer._id,
      type: "ACCOUNT_UPDATED",
      title: "Account updated",
      body: "Your account is ready.",
      data: {},
      isDemo: false,
    });

    const report = await resetDemoData({ confirm: true });

    expect(report.realSavedJobsRemoved).toBe(1);
    expect(report.realNotificationsRemoved).toBe(1);
    expect(report.batchesReset).toBe(1);
    expect(report.counts.jobs).toBe(SMALL_SEED.jobs);
    expect(report.counts.users).toBe(seeded.counts.users);
    expect(Object.values(await countDemoDocuments()).every((count) => count === 0)).toBe(true);

    expect(await UserModel.countDocuments({ isDemo: { $ne: true } })).toBe(realCounts.users);
    expect(await JobModel.countDocuments({ isDemo: { $ne: true } })).toBe(realCounts.jobs);
    expect(await TransactionModel.countDocuments({ isDemo: { $ne: true } })).toBe(realCounts.transactions);
    expect(await SubscriptionModel.countDocuments({ isDemo: { $ne: true } })).toBe(realCounts.subscriptions);
    expect(await TransactionModel.exists({ _id: realTransaction._id })).not.toBeNull();
    expect(await SavedJobModel.exists({ _id: realSavedJob._id })).not.toBeNull();
    expect(await SavedJobModel.exists({ _id: savedDemoJob._id })).toBeNull();
    expect(await NotificationModel.exists({ _id: aboutDemoJob._id })).toBeNull();
    expect(await NotificationModel.exists({ _id: unrelated._id })).not.toBeNull();

    const batch = await DemoMetadataModel.findOne({ batchId: seeded.batchId }).lean();
    expect(batch).toMatchObject({ status: "RESET" });
    expect(batch?.resetAt).toBeInstanceOf(Date);
    expect(await AuditLogModel.countDocuments({ action: "demo.reset" })).toBe(1);

    const overview = await getDemoDataOverview();
    expect(overview).toMatchObject({ total: 0, seeded: false, running: null });
  });
});

describe("generateAdditionalDemoData", () => {
  it("adds a new batch with its own seed that keeps the data coherent", async () => {
    const seeded = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    const clientsBefore = await UserModel.countDocuments({ isDemo: true, role: "CLIENT" });

    const generated = await generateAdditionalDemoData({ jobs: 12, freelancers: 6, clients: 3 });

    expect(generated).toMatchObject({ kind: "GENERATE", seed: seeded.seed + 1 });
    expect(generated.batchId).not.toBe(seeded.batchId);
    expect(generated.counts).toMatchObject({ users: 9, freelancerProfiles: 6, clientProfiles: 3, jobs: 12 });
    expect(await JobModel.countDocuments({ demoBatchId: generated.batchId })).toBe(12);
    expect(await UserModel.countDocuments({ isDemo: true, role: "CLIENT" })).toBe(clientsBefore + 3);
    expect(await DemoMetadataModel.findOne({ batchId: generated.batchId }).lean()).toMatchObject({ kind: "GENERATE", status: "COMPLETE" });
    expect(await AuditLogModel.countDocuments({ action: "demo.generate", targetId: generated.batchId })).toBe(1);

    const integrity = await verifyDemoData();
    expect(integrity.checks.filter((check) => !check.passed)).toEqual([]);

    const next = await generateAdditionalDemoData({ jobs: 4 });
    expect(next.seed).toBe(seeded.seed + 2);
    expect(next.counts.jobs).toBe(4);
    expect((await verifyDemoData()).ok).toBe(true);

    const overview = await getDemoDataOverview();
    expect(overview.batches.map((batch) => batch.kind)).toEqual(["GENERATE", "GENERATE", "SEED"]);
    expect(overview.seeded).toBe(true);
  });

  it("refuses jobs without any demo client to post them", async () => {
    await expect(generateAdditionalDemoData({ jobs: 5 })).rejects.toBeInstanceOf(ValidationError);
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);
  });
});
