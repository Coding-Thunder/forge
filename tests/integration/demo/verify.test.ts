import mongoose, { Types } from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { CategoryModel } from "@/server/models/category";
import { ContractModel } from "@/server/models/contract";
import { ConversationModel } from "@/server/models/conversation";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { MessageModel } from "@/server/models/message";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ProposalModel } from "@/server/models/proposal";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { seedDemoData, verifyDemoData, type SeedQuantities, type SeedReport } from "@/server/seed";
import { createJob, createUser } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { insertTaxonomy, TEST_ANCHOR } from "./helpers";

/**
 * Each integrity check of `pnpm demo:verify` (src/server/seed/verify.ts)
 * against a freshly seeded batch with one rule broken on purpose: the check
 * that owns the rule fails and names the problem; an untouched batch passes.
 */

setupTestDatabase();

const QUANTITIES: SeedQuantities = {
  freelancers: 12,
  clients: 4,
  jobs: 16,
  proposals: 40,
  contracts: 8,
  reviews: 6,
  messages: 40,
  portfolioProjects: 10,
  notifications: 30,
};

const HOUR_MS = 60 * 60 * 1000;

async function seed(): Promise<SeedReport> {
  return seedDemoData({ ...QUANTITIES, anchorDate: TEST_ANCHOR });
}

/** The details of a failed check (the test fails when the check passed). */
async function failure(name: string): Promise<string> {
  const report = await verifyDemoData();
  const check = report.checks.find((entry) => entry.name === name);
  if (!check) throw new Error(`no check named "${name}"`);
  expect(check.passed, `${name}: ${check.details}`).toBe(false);
  expect(report.ok).toBe(false);
  return check.details;
}

async function one<T>(query: Promise<T | null>, what: string): Promise<T> {
  const found = await query;
  if (!found) throw new Error(`the seed has no ${what}`);
  return found;
}

beforeEach(async () => {
  await insertTaxonomy();
});

describe("demo:verify", () => {
  it("passes every check on an untouched batch", async () => {
    await seed();
    const report = await verifyDemoData();
    expect(report.checks.filter((check) => !check.passed)).toEqual([]);
    expect(report.checks.map((check) => check.name)).toEqual([
      "Demo batches",
      "References resolve",
      "Demo and real data stay separate",
      "Statuses are coherent",
      "Counters match the records",
      "Timestamps are in order",
      "Demo emails use the reserved domain",
      "Only showcase accounts can sign in",
      "Memberships and payment records stay in their realm",
    ]);
  });

  describe("Demo batches", () => {
    it("flags a demo record without a batch", async () => {
      await seed();
      const job = await one(JobModel.findOne({ isDemo: true }).lean(), "demo job");
      await JobModel.collection.updateOne({ _id: job._id }, { $set: { demoBatchId: null } });
      expect(await failure("Demo batches")).toContain(`demo jobs record ${job._id.toHexString()} has no batch`);
    });

    it("flags a demo record from a batch that does not exist", async () => {
      await seed();
      const milestone = await one(MilestoneModel.findOne({ isDemo: true }).lean(), "demo milestone");
      await MilestoneModel.collection.updateOne({ _id: milestone._id }, { $set: { demoBatchId: "demo-seed-unknown" } });
      expect(await failure("Demo batches")).toContain("demo milestones records from unknown or finished batch demo-seed-unknown");
    });

    it("flags a real record that carries a demo batch id", async () => {
      const report = await seed();
      const client = await createUser({ role: "CLIENT" });
      const job = await createJob({ client: client._id });
      await JobModel.collection.updateOne({ _id: job._id }, { $set: { demoBatchId: report.batchId } });
      expect(await failure("Demo batches")).toContain("1 real jobs records carry a demo batch id");
    });

    it("accepts later showcase activity without a batch id", async () => {
      await seed();
      const showcase = await one(UserModel.findOne({ isShowcase: true, role: "FREELANCER" }).lean(), "showcase freelancer");
      await NotificationModel.create({ user: showcase._id, type: "SYSTEM", title: "Welcome back", body: "Your sample workspace is ready.", isDemo: true });
      const report = await verifyDemoData();
      const batches = report.checks.find((check) => check.name === "Demo batches");
      expect(batches).toMatchObject({ passed: true, details: expect.stringContaining("1 record of later showcase activity excepted") });
    });
  });

  describe("References resolve", () => {
    it("flags a status change by someone who does not exist", async () => {
      await seed();
      const proposal = await one(ProposalModel.findOne({ isDemo: true }).lean(), "demo proposal");
      const ghost = new Types.ObjectId();
      await ProposalModel.collection.updateOne({ _id: proposal._id }, { $set: { "statusHistory.0.by": ghost } });
      expect(await failure("References resolve")).toContain(`proposals.statusHistory.by points at missing users record ${ghost.toHexString()}`);
    });

    it("flags a notification that names a missing record", async () => {
      await seed();
      const notification = await one(NotificationModel.findOne({ isDemo: true, "data.contractId": { $exists: true } }).lean(), "contract notification");
      const ghost = new Types.ObjectId().toHexString();
      await NotificationModel.collection.updateOne({ _id: notification._id }, { $set: { "data.contractId": ghost } });
      expect(await failure("References resolve")).toContain(`notifications.data.contractId points at missing contracts record ${ghost}`);
    });

    it("flags a portfolio project in a category that does not exist", async () => {
      await seed();
      const project = await one(PortfolioProjectModel.findOne({ isDemo: true }).lean(), "demo portfolio project");
      const ghost = new Types.ObjectId();
      expect(await CategoryModel.exists({ _id: ghost })).toBeNull();
      await PortfolioProjectModel.collection.updateOne({ _id: project._id }, { $set: { category: ghost } });
      expect(await failure("References resolve")).toContain(`category ${ghost.toHexString()} does not exist`);
    });
  });

  describe("Demo and real data stay separate", () => {
    it("flags a demo proposal from a real freelancer", async () => {
      await seed();
      const freelancer = await createUser({ role: "FREELANCER" });
      const proposal = await one(ProposalModel.findOne({ isDemo: true, status: "SUBMITTED" }).lean(), "submitted demo proposal");
      await ProposalModel.collection.updateOne({ _id: proposal._id }, { $set: { freelancer: freelancer._id } });
      expect(await failure("Demo and real data stay separate")).toContain(`demo proposals.freelancer points at real users record ${freelancer._id.toHexString()}`);
    });

    it("flags a real job posted for a demo client", async () => {
      await seed();
      const client = await one(UserModel.findOne({ isDemo: true, role: "CLIENT", isShowcase: { $ne: true } }).lean(), "demo client");
      await createJob({ client: client._id });
      expect(await failure("Demo and real data stay separate")).toContain("1 real jobs point at demo accounts or jobs");
    });
  });

  describe("Statuses are coherent", () => {
    it("flags a filled job without a hire", async () => {
      await seed();
      const hired = await ContractModel.distinct("job", { isDemo: true });
      const job = await one(JobModel.findOne({ isDemo: true, _id: { $nin: hired }, status: { $in: ["OPEN", "CLOSED"] } }).lean(), "job without contracts");
      await JobModel.collection.updateOne({ _id: job._id }, { $set: { status: "FILLED", closedAt: job.closedAt ?? job.publishedAt } });
      expect(await failure("Statuses are coherent")).toContain(`filled job ${job._id.toHexString()} has no accepted contract`);
    });

    it("flags a completed contract without an approved milestone", async () => {
      await seed();
      const contract = await one(ContractModel.findOne({ isDemo: true, status: "COMPLETED" }).lean(), "completed contract");
      await MilestoneModel.collection.updateMany(
        { contract: contract._id },
        { $set: { status: "CANCELLED", approval: null, "payment.status": "UNPAID", "payment.transaction": null, "payment.recordedAt": null, "payment.confirmedAt": null } },
      );
      expect(await failure("Statuses are coherent")).toContain(`completed contract ${contract._id.toHexString()} has no approved milestone`);
    });

    it("flags a status that disagrees with its history", async () => {
      await seed();
      const proposal = await one(ProposalModel.findOne({ isDemo: true, status: "SUBMITTED", statusHistory: { $size: 1 } }).lean(), "submitted proposal");
      await ProposalModel.collection.updateOne({ _id: proposal._id }, { $set: { status: "SHORTLISTED" } });
      expect(await failure("Statuses are coherent")).toContain(`proposal ${proposal._id.toHexString()} is SHORTLISTED but its history ends with SUBMITTED`);
    });

    it("flags a conversation between people other than its contract's parties", async () => {
      await seed();
      const conversation = await one(ConversationModel.findOne({ isDemo: true, "context.contract": { $ne: null } }).lean(), "contract conversation");
      const stranger = await one(
        UserModel.findOne({ isDemo: true, _id: { $nin: conversation.participants } }).lean(),
        "demo account outside the conversation",
      );
      await ConversationModel.collection.updateOne({ _id: conversation._id }, { $set: { "participants.0": stranger._id } });
      expect(await failure("Statuses are coherent")).toContain(`conversation ${conversation._id.toHexString()} is not between the parties of its contract`);
    });
  });

  describe("Counters match the records", () => {
    it("flags a fixed-price contract whose milestones do not add up to its amount", async () => {
      await seed();
      const contract = await one(ContractModel.findOne({ isDemo: true, type: "FIXED" }).lean(), "fixed-price contract");
      await ContractModel.collection.updateOne({ _id: contract._id }, { $inc: { amount: 10000 } });
      expect(await failure("Counters match the records")).toContain(`fixed-price contract ${contract._id.toHexString()} is ${contract.amount + 10000}`);
    });

    it("flags an account that points at someone else's membership", async () => {
      await seed();
      const [first, second] = await SubscriptionModel.find({ isDemo: true }).limit(2).lean();
      if (!first || !second) throw new Error("the seed has fewer than two demo memberships");
      await UserModel.collection.updateOne({ _id: first.user }, { $set: { subscription: second._id } });
      expect(await failure("Counters match the records")).toContain(`account ${first.user.toHexString()} points at another account's membership`);
    });

    it("flags a conversation preview without messages", async () => {
      await seed();
      const conversation = await one(ConversationModel.findOne({ isDemo: true, lastMessage: { $ne: null } }).lean(), "conversation with messages");
      await MessageModel.collection.deleteMany({ conversation: conversation._id });
      expect(await failure("Counters match the records")).toContain(`conversation ${conversation._id.toHexString()} has a preview but no messages`);
    });
  });

  describe("Timestamps are in order", () => {
    it("flags an event in the future", async () => {
      await seed();
      const job = await one(JobModel.findOne({ isDemo: true, status: "CLOSED" }).lean(), "closed job");
      await JobModel.collection.updateOne({ _id: job._id }, { $set: { closedAt: new Date(Date.now() + 24 * HOUR_MS) } });
      expect(await failure("Timestamps are in order")).toContain(`job ${job._id.toHexString()} has an event in the future`);
    });

    it("flags an invitation answered before it was sent", async () => {
      await seed();
      const invitation = await one(JobInvitationModel.findOne({ isDemo: true }).lean(), "demo invitation");
      await JobInvitationModel.collection.updateOne({ _id: invitation._id }, { $set: { respondedAt: new Date(invitation.createdAt.getTime() - HOUR_MS) } });
      expect(await failure("Timestamps are in order")).toContain(`invitation ${invitation._id.toHexString()} was answered before it was sent`);
    });

    it("flags a notification read before it was sent", async () => {
      await seed();
      const notification = await one(NotificationModel.findOne({ isDemo: true }).lean(), "demo notification");
      await NotificationModel.collection.updateOne({ _id: notification._id }, { $set: { readAt: new Date(notification.createdAt.getTime() - HOUR_MS) } });
      expect(await failure("Timestamps are in order")).toContain(`notification ${notification._id.toHexString()} was read before it was sent`);
    });

    it("flags a portfolio project older than its freelancer's account", async () => {
      await seed();
      const project = await one(PortfolioProjectModel.findOne({ isDemo: true }).lean(), "demo portfolio project");
      const freelancer = await one(UserModel.findById(project.freelancer).lean(), "the project's freelancer");
      await PortfolioProjectModel.collection.updateOne({ _id: project._id }, { $set: { createdAt: new Date(freelancer.createdAt.getTime() - HOUR_MS) } });
      expect(await failure("Timestamps are in order")).toContain(`portfolio project ${project._id.toHexString()} predates its freelancer's account`);
    });
  });

  describe("Demo emails use the reserved domain", () => {
    it("flags a demo account outside the reserved domain", async () => {
      await seed();
      const user = await one(UserModel.findOne({ isDemo: true, isShowcase: { $ne: true } }).lean(), "demo account");
      await UserModel.collection.updateOne({ _id: user._id }, { $set: { email: "someone@example.com" } });
      expect(await failure("Demo emails use the reserved domain")).toContain(`demo account ${user._id.toHexString()} uses someone@example.com`);
    });

    it("flags a real account on the demo domain", async () => {
      await seed();
      const real = await createUser();
      await UserModel.collection.updateOne({ _id: real._id }, { $set: { email: "someone.real@demo.forge.invalid" } });
      expect(await failure("Demo emails use the reserved domain")).toContain("1 real accounts use the demo email domain");
    });
  });

  describe("Only showcase accounts can sign in", () => {
    it("flags a login on an ordinary demo account", async () => {
      await seed();
      const user = await one(UserModel.findOne({ isDemo: true, isShowcase: { $ne: true } }).lean(), "demo account");
      const db = mongoose.connection.db;
      if (!db) throw new Error("MongoDB is not connected.");
      const now = new Date();
      await db.collection("accounts").insertOne({ userId: user._id, accountId: user._id.toHexString(), providerId: "credential", password: "fixture-hash", createdAt: now, updatedAt: now });
      expect(await failure("Only showcase accounts can sign in")).toContain(`demo account ${user._id.toHexString()} has a credential login`);
    });

    it("flags an ordinary demo account that lists sign-in methods", async () => {
      await seed();
      const user = await one(UserModel.findOne({ isDemo: true, isShowcase: { $ne: true } }).lean(), "demo account");
      await UserModel.collection.updateOne({ _id: user._id }, { $set: { authProviders: ["credential"] } });
      expect(await failure("Only showcase accounts can sign in")).toContain(`demo account ${user._id.toHexString()} lists sign-in methods`);
    });

    it("accepts the showcase accounts' own logins", async () => {
      await seed();
      const db = mongoose.connection.db;
      if (!db) throw new Error("MongoDB is not connected.");
      const showcase = await UserModel.find({ isShowcase: true }).select({ _id: 1 }).lean();
      expect(showcase).toHaveLength(2);
      expect(await db.collection("accounts").countDocuments({ userId: { $in: showcase.map((user) => user._id) }, providerId: "credential" })).toBe(2);
      const report = await verifyDemoData();
      expect(report.checks.find((check) => check.name === "Only showcase accounts can sign in")).toMatchObject({ passed: true });
    });
  });

  describe("Memberships and payment records stay in their realm", () => {
    it("flags a demo payment record that revenue would count", async () => {
      await seed();
      const payment = await one(TransactionModel.findOne({ isDemo: true }).lean(), "demo payment record");
      await TransactionModel.collection.updateOne({ _id: payment._id }, { $set: { environment: "TEST" } });
      expect(await failure("Memberships and payment records stay in their realm")).toContain("1 demo payment records would count as revenue or payment volume");
    });

    it("flags a demo membership that member counts would include", async () => {
      await seed();
      const membership = await one(SubscriptionModel.findOne({ isDemo: true }).lean(), "demo membership");
      await SubscriptionModel.collection.updateOne({ _id: membership._id }, { $set: { source: "COMPLIMENTARY" } });
      expect(await failure("Memberships and payment records stay in their realm")).toContain("1 demo memberships would count as paid or complimentary memberships");
    });
  });
});
