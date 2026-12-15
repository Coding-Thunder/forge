import mongoose from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { env } from "@/lib/env";
import { AuditLogModel } from "@/server/models/audit-log";
import { CategoryModel } from "@/server/models/category";
import { ClientProfileModel } from "@/server/models/client-profile";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { InvoiceModel } from "@/server/models/invoice";
import { JobModel } from "@/server/models/job";
import { MessageModel } from "@/server/models/message";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import { PlatformSettingsModel } from "@/server/models/platform-settings";
import { SkillModel } from "@/server/models/skill";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel, type UserDocument } from "@/server/models/user";
import { WithdrawalModel } from "@/server/models/withdrawal";
import { seedDemoData, verifyDemoData, type SeedQuantities } from "@/server/seed";
import { DEMO_COLLECTIONS } from "@/server/seed/collections";
import { loadTakenIdentifiers } from "@/server/seed/context";
import {
  planProductionSeed,
  ProductionSeedBusyError,
  ProductionSeedFailedError,
  ProductionSeedRefusedError,
  runProductionSeed,
  verifyProductionSeed,
  type ProductionSeedOptions,
} from "@/server/seed/production";
import { buildProductionWorld, PRODUCTION_SEED_QUANTITIES } from "@/server/seed/production-world";
import { loadTaxonomy } from "@/server/seed/taxonomy";
import { createClientProfile, createJob, createPlatformSettings, createUser } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { insertTaxonomy, TEST_ANCHOR } from "./helpers";

/**
 * The production marketplace seed (src/server/seed/production.ts) against
 * the ephemeral test database (mode "test"), with small quantities through
 * the test-only option: a dry run writes nothing, --yes inserts exactly the
 * plan once, an interrupted run resumes without duplicates, real records are
 * never changed, and nothing financial or credential-like is created.
 */

setupTestDatabase();

const QUANTITIES: SeedQuantities = {
  freelancers: 24,
  clients: 8,
  jobs: 24,
  proposals: 80,
  contracts: 10,
  reviews: 8,
  messages: 80,
  portfolioProjects: 24,
  notifications: 0,
};
const HOUR_MS = 60 * 60 * 1000;

let owner: UserDocument;

function databaseName(): string {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  return db.databaseName;
}

function options(overrides: Partial<ProductionSeedOptions> = {}): ProductionSeedOptions & { actorEmail: string } {
  return { confirmDatabase: databaseName(), actorEmail: owner.email, anchor: TEST_ANCHOR, test: { quantities: QUANTITIES }, ...overrides };
}

const total = (counts: Record<string, number>) => Object.values(counts).reduce((sum, count) => sum + count, 0);

/** Documents in every collection of the test database (missing collections count as empty). */
async function collectionCounts(): Promise<Record<string, number>> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  const collections = await db.collections();
  const entries = await Promise.all(collections.map(async (collection) => [collection.collectionName, await collection.countDocuments({})] as const));
  return Object.fromEntries(entries.filter(([, count]) => count > 0));
}

/** Every document of every collection that holds any, field by field (so an update shows, not only an insert or a delete). */
async function databaseDocuments(): Promise<Record<string, unknown[]>> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  const collections = await db.collections();
  const entries = await Promise.all(collections.map(async (collection) => [collection.collectionName, await collection.find({}).sort({ _id: 1 }).toArray()] as const));
  return Object.fromEntries(entries.filter(([, documents]) => documents.length > 0));
}

/** Documents of a batch per demo-capable collection. */
async function batchCounts(batchId: string): Promise<Record<string, number>> {
  const entries = await Promise.all(DEMO_COLLECTIONS.map(async (entry) => [entry.name, await entry.model.collection.countDocuments({ isDemo: true, demoBatchId: batchId })] as const));
  return Object.fromEntries(entries);
}

function expectCountsMatchPlan(stored: Record<string, number>, planned: Record<string, number>): void {
  for (const entry of DEMO_COLLECTIONS) expect(stored[entry.name] ?? 0, entry.name).toBe(planned[entry.name] ?? 0);
}

beforeEach(async () => {
  await insertTaxonomy();
  await createPlatformSettings({ features: { demoMode: false, showcaseLogins: false } });
  owner = await createUser({ role: "SUPER_ADMIN", username: null });
});

describe("dry run", () => {
  it("builds the plan without writing anything", async () => {
    const before = await databaseDocuments();
    const plan = await planProductionSeed(options());
    expect(await databaseDocuments()).toEqual(before);
    expect(plan).toMatchObject({ status: "would-create", batch: null, attempt: 1, seed: env().DEMO_SEED, anchorAt: TEST_ANCHOR.toISOString(), digestMatches: null });
    expect(plan.target).toMatchObject({ mode: "test", database: databaseName() });
    expect(plan.planned).toMatchObject({ users: QUANTITIES.freelancers + QUANTITIES.clients, jobs: QUANTITIES.jobs, proposals: QUANTITIES.proposals, subscriptions: 0, transactions: 0, notifications: 0 });
    expect(total(plan.stored)).toBe(0);
    expect(plan.checks.every((check) => check.passed)).toBe(true);
    expect(plan.checks.map((check) => check.name)).toEqual(
      expect.arrayContaining(["Indexes are built", "Show demo data is off", "No other demo data", "No collisions with existing records", "The actor is an active super admin"]),
    );
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);
  });

  it("refuses while Show demo data is on, and without a settings document", async () => {
    await createPlatformSettings({ features: { demoMode: true } });
    const error = await catchError(planProductionSeed(options()));
    expect(error).toBeInstanceOf(ProductionSeedRefusedError);
    const failed = (error as ProductionSeedRefusedError).checks.filter((check) => !check.passed);
    expect(failed.map((check) => check.name)).toEqual(["Show demo data is off"]);
    expect(failed[0]?.details).toMatch(/Show demo data is on/);
    await expect(runProductionSeed(options())).rejects.toBeInstanceOf(ProductionSeedRefusedError);

    await PlatformSettingsModel.collection.deleteMany({});
    await expect(planProductionSeed(options())).rejects.toThrow(/There is no platform settings document yet/);
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);
    expect(await PlatformSettingsModel.countDocuments({})).toBe(0);
  });
});

describe("--yes", () => {
  it("inserts exactly the planned records once and marks the batch COMPLETE with profile PRODUCTION", async () => {
    const report = await runProductionSeed(options());
    expect(report).toMatchObject({ status: "seeded", resumed: false, attempt: 1, anchorAt: TEST_ANCHOR.toISOString() });
    expect(report.batchId).toMatch(/^prod-seed-\d{8}T\d{6}Z-[0-9a-f]{6}$/);
    expect(report.inserted).toEqual(Object.fromEntries(Object.entries(report.planned)));
    expect(total(report.skipped)).toBe(0);
    expect(report.checks.filter((check) => !check.passed)).toEqual([]);
    expect(report.checks.map((check) => check.name)).toEqual(expect.arrayContaining(["Every planned record is stored", "Production sample has no logins or payments", "Demo batches"]));

    const batch = await DemoMetadataModel.findOne({ batchId: report.batchId }).lean();
    expect(batch).toMatchObject({ kind: "SEED", status: "COMPLETE", profile: "PRODUCTION", lock: null, progress: null, attempts: 1, worldDigest: report.digest, seed: env().DEMO_SEED });
    expect(batch?.taxonomyDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(batch?.claimToken).toMatch(/^[0-9a-f]{32}$/);
    expect(String(batch?.createdBy)).toBe(owner._id.toHexString());
    expect(batch?.counts).toEqual(report.planned);
    expectCountsMatchPlan(await batchCounts(report.batchId), report.planned);
    expect(await UserModel.countDocuments({ isDemo: true })).toBe(QUANTITIES.freelancers + QUANTITIES.clients);
    expect((await verifyDemoData()).ok).toBe(true);
    const verified = await verifyProductionSeed({ confirmDatabase: databaseName() });
    expect(verified.checks.filter((check) => !check.passed)).toEqual([]);
    expect(verified.ok).toBe(true);
    expect(await AuditLogModel.countDocuments({ action: "demo.production_seed", targetId: report.batchId })).toBe(1);
  });

  it("creates no credentials, memberships, payment records, invoices or notifications", async () => {
    const report = await runProductionSeed(options());
    const db = mongoose.connection.db;
    if (!db) throw new Error("not connected");
    const users = await UserModel.find({ demoBatchId: report.batchId }).select({ _id: 1 }).lean();
    expect(users).toHaveLength(QUANTITIES.freelancers + QUANTITIES.clients);
    const userIds = [...users.map((user) => user._id), ...users.map((user) => user._id.toHexString())];
    expect(await db.collection("accounts").countDocuments({ userId: { $in: userIds } })).toBe(0);
    expect(await db.collection("sessions").countDocuments({ userId: { $in: userIds } })).toBe(0);
    for (const model of [SubscriptionModel, TransactionModel, InvoiceModel, WithdrawalModel, NotificationModel] as const) {
      expect(await model.collection.countDocuments({ isDemo: true }), model.modelName).toBe(0);
    }
    expect(
      await UserModel.countDocuments({
        demoBatchId: report.batchId,
        $or: [{ emailVerified: true }, { isShowcase: true }, { "authProviders.0": { $exists: true } }, { subscription: { $ne: null } }, { email: { $not: /@demo\.forge\.invalid$/ } }],
      }),
    ).toBe(0);
    expect(await MilestoneModel.countDocuments({ demoBatchId: report.batchId })).toBeGreaterThan(0);
    expect(await MilestoneModel.countDocuments({ demoBatchId: report.batchId, $or: [{ "payment.status": { $ne: "UNPAID" } }, { "payment.transaction": { $ne: null } }] })).toBe(0);
  });

  it("is a no-op once the batch is complete", async () => {
    const first = await runProductionSeed(options());
    const before = await collectionCounts();
    const second = await runProductionSeed(options());
    expect(second).toMatchObject({ status: "already-seeded", batchId: first.batchId, inserted: {}, skipped: {} });
    const plan = await planProductionSeed(options());
    expect(plan).toMatchObject({ status: "already-seeded", batch: { batchId: first.batchId, status: "COMPLETE" } });
    expect(await collectionCounts()).toEqual(before);

    // Still a no-op after Show demo data was turned on, and a different seed creates no second batch.
    await createPlatformSettings({ features: { demoMode: true } });
    const third = await runProductionSeed(options({ seed: 99 }));
    expect(third).toMatchObject({ status: "already-seeded", batchId: first.batchId });
    expect(third.warnings.join(" ")).toMatch(/--seed 99 is ignored/);
    expect(await DemoMetadataModel.countDocuments({})).toBe(1);
  });

  it("requires an active, real super admin as the actor", async () => {
    await expect(runProductionSeed(options({ actorEmail: "nobody@forge.test" }))).rejects.toThrow(/no account uses that email/);
    const admin = await createUser({ role: "ADMIN", username: null });
    await expect(runProductionSeed(options({ actorEmail: admin.email }))).rejects.toThrow(/not a super admin/);
    const suspended = await createUser({ role: "SUPER_ADMIN", username: null, status: "SUSPENDED" });
    await expect(runProductionSeed(options({ actorEmail: suspended.email }))).rejects.toThrow(/not active/);
    const sample = await createUser({ role: "SUPER_ADMIN", username: null, isDemo: true });
    await expect(runProductionSeed(options({ actorEmail: sample.email }))).rejects.toThrow(/demo account/);
    const deleted = await createUser({ role: "SUPER_ADMIN", username: null, deletedAt: new Date() });
    await expect(runProductionSeed(options({ actorEmail: deleted.email }))).rejects.toThrow(/deleted/);
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);
    expect(await UserModel.countDocuments({ isDemo: true })).toBe(1);
  });
});

describe("interrupted runs", () => {
  it("leave a FAILED batch that the next run resumes to COMPLETE without duplicates", async () => {
    const error = await catchError(runProductionSeed(options({ test: { quantities: QUANTITIES, interruptAfterDocuments: 150 } })));
    expect(error).toBeInstanceOf(ProductionSeedFailedError);
    const failed = await DemoMetadataModel.findOne({ profile: "PRODUCTION" }).lean();
    if (!failed) throw new Error("no production batch");
    expect(failed).toMatchObject({ status: "FAILED", lock: null, attempts: 1 });
    expect(failed.error).toMatch(/Interrupted by the test hook/);
    const partial = total(await batchCounts(failed.batchId));
    expect(partial).toBeGreaterThanOrEqual(150);

    const plan = await planProductionSeed(options());
    expect(plan).toMatchObject({ status: "would-resume", attempt: 2, digestMatches: true, batch: { batchId: failed.batchId, status: "FAILED" } });
    expect(total(plan.stored)).toBe(partial);

    const resumed = await runProductionSeed(options());
    expect(resumed).toMatchObject({ status: "seeded", resumed: true, batchId: failed.batchId, attempt: 2 });
    expect(total(resumed.skipped)).toBe(partial);
    expect(total(resumed.inserted)).toBe(total(resumed.planned) - partial);
    expectCountsMatchPlan(await batchCounts(failed.batchId), resumed.planned);
    expect(await DemoMetadataModel.findOne({ batchId: failed.batchId }).lean()).toMatchObject({ status: "COMPLETE", attempts: 2, error: null, lock: null });
    expect(await DemoMetadataModel.countDocuments({})).toBe(1);
    expect((await verifyDemoData()).ok).toBe(true);
  });

  it("leave a stalled batch: busy while its heartbeat is fresh, taken over once it is stale", async () => {
    await expect(runProductionSeed(options({ test: { quantities: QUANTITIES, interruptAfterDocuments: 150, interruptAs: "crash" } }))).rejects.toThrow(/Simulated crash/);
    const stalled = await DemoMetadataModel.findOne({ profile: "PRODUCTION" }).lean();
    if (!stalled) throw new Error("no production batch");
    expect(stalled).toMatchObject({ status: "SEEDING", lock: "demo-data", attempts: 1 });
    await expect(runProductionSeed(options())).rejects.toBeInstanceOf(ProductionSeedBusyError);
    await expect(planProductionSeed(options())).rejects.toBeInstanceOf(ProductionSeedBusyError);

    const longAgo = new Date(Date.now() - 2 * HOUR_MS);
    await DemoMetadataModel.updateOne({ _id: stalled._id }, { $set: { heartbeatAt: longAgo } });
    const resumed = await runProductionSeed(options());
    expect(resumed).toMatchObject({ status: "seeded", resumed: true, batchId: stalled.batchId, attempt: 2 });
    expect(total(resumed.skipped)).toBeGreaterThanOrEqual(150);
    expectCountsMatchPlan(await batchCounts(stalled.batchId), resumed.planned);
    expect(await DemoMetadataModel.findOne({ batchId: stalled.batchId }).lean()).toMatchObject({ status: "COMPLETE", lock: null });
  });

  it("stop without touching the batch once another run took it over", async () => {
    const otherToken = "f".repeat(32);
    let takeover: Promise<unknown> | null = null;
    const error = await catchError(
      runProductionSeed(
        options({
          onProgress: (step) => {
            // While this run writes, another one takes the batch over (as it does once a heartbeat is ten minutes old).
            if (takeover === null && step.stage.startsWith("Writing")) {
              takeover = DemoMetadataModel.updateOne({ profile: "PRODUCTION", status: "SEEDING" }, { $set: { claimToken: otherToken }, $inc: { attempts: 1 } }).exec();
            }
          },
        }),
      ),
    );
    await takeover;
    expect(takeover).not.toBeNull();
    expect(error).toBeInstanceOf(ProductionSeedFailedError);
    expect((error as Error).message).toMatch(/Another run took over batch .* This run stopped without changing it further/);
    // The batch stays as the other run left it: not completed, not failed, its records kept.
    const batch = await DemoMetadataModel.findOne({ profile: "PRODUCTION" }).lean();
    if (!batch) throw new Error("no production batch");
    expect(batch).toMatchObject({ status: "SEEDING", claimToken: otherToken, attempts: 2, error: null, finishedAt: null, lock: "demo-data" });
    expect(total(await batchCounts(batch.batchId))).toBeGreaterThan(0);
    expect(await AuditLogModel.countDocuments({ targetId: batch.batchId })).toBe(0);
  });

  it("refuse to resume with another seed or anchor", async () => {
    await catchError(runProductionSeed(options({ test: { quantities: QUANTITIES, interruptAfterDocuments: 150 } })));
    await expect(runProductionSeed(options({ seed: 99 }))).rejects.toThrow(/uses seed .*omit --seed/);
    await expect(runProductionSeed(options({ anchor: new Date("2026-11-01T06:30:00.000Z") }))).rejects.toThrow(/is anchored at/);
    await expect(runProductionSeed(options({ test: { quantities: { ...QUANTITIES, jobs: 30 } } }))).rejects.toThrow(/other quantities/);
    expect(await DemoMetadataModel.findOne({ profile: "PRODUCTION" }).lean()).toMatchObject({ status: "FAILED", attempts: 1 });
  });

  it("fail without deleting anything when the rebuilt world differs", async () => {
    await catchError(runProductionSeed(options({ test: { quantities: QUANTITIES, interruptAfterDocuments: 150 } })));
    const failed = await DemoMetadataModel.findOne({ profile: "PRODUCTION" }).lean();
    if (!failed) throw new Error("no production batch");
    const before = await collectionCounts();

    // A category was retired since the first attempt: the world changes.
    const category = await CategoryModel.findOneAndUpdate({}, { $set: { isActive: false } }, { sort: { order: 1 } }).lean();
    if (!category) throw new Error("no category");
    const plan = await catchError(planProductionSeed(options()));
    expect(plan).toBeInstanceOf(ProductionSeedRefusedError);
    const error = await catchError(runProductionSeed(options()));
    expect(error).toBeInstanceOf(ProductionSeedFailedError);
    expect((error as Error).message).toMatch(/differs from the one the first attempt started writing/);
    expect((error as Error).message).toMatch(/the categories or skills changed since/);
    expect(await DemoMetadataModel.findOne({ batchId: failed.batchId }).lean()).toMatchObject({ status: "FAILED", attempts: 2, worldDigest: failed.worldDigest });
    const after = await collectionCounts();
    expect({ ...after, auditLogs: 0 }).toEqual({ ...before, auditLogs: 0 });

    // With the taxonomy restored, it resumes.
    await CategoryModel.updateOne({ _id: category._id }, { $set: { isActive: true } });
    await expect(runProductionSeed(options())).resolves.toMatchObject({ status: "seeded", batchId: failed.batchId, attempt: 3 });
  });

  it("accept a rebuilt world when nothing of the batch is stored (after a rehearsal reset)", async () => {
    await catchError(runProductionSeed(options({ test: { quantities: QUANTITIES, interruptAfterDocuments: 150 } })));
    const failed = await DemoMetadataModel.findOne({ profile: "PRODUCTION" }).lean();
    if (!failed) throw new Error("no production batch");
    for (const entry of DEMO_COLLECTIONS) await entry.model.collection.deleteMany({ demoBatchId: failed.batchId });
    await CategoryModel.updateOne({}, { $set: { isActive: false } });

    const resumed = await runProductionSeed(options());
    expect(resumed).toMatchObject({ status: "seeded", batchId: failed.batchId, attempt: 2 });
    expect(total(resumed.skipped)).toBe(0);
    const batch = await DemoMetadataModel.findOne({ batchId: failed.batchId }).lean();
    expect(batch?.worldDigest).toBe(resumed.digest);
    expect(batch?.worldDigest).not.toBe(failed.worldDigest);
  });
});

describe("real records", () => {
  it("are never changed, and the world avoids their usernames, slugs and company names", async () => {
    // What the world would use if nothing were taken.
    const taxonomy = await loadTaxonomy();
    const predicted = buildProductionWorld({
      seed: env().DEMO_SEED,
      batchId: "prod-seed-prediction",
      anchor: TEST_ANCHOR,
      quantities: QUANTITIES,
      taxonomy,
      taken: { emails: new Set(), usernames: new Set(), companyNames: new Set() },
      takenSlugs: new Set(),
    }).documents;
    const username = predicted.users[0]?.username ?? "";
    const slug = predicted.jobs[0]?.slug ?? "";
    const company = predicted.clientProfiles.find((profile) => profile.companyName)?.companyName ?? "";
    expect([username, slug, company].every(Boolean)).toBe(true);

    const freelancer = await createUser({ role: "FREELANCER", username });
    const client = await createUser({ role: "CLIENT" });
    await createClientProfile({ user: client._id, companyName: company });
    // In a category of the platform taxonomy, so the taxonomy (and with it the world) stays the same.
    const skill = await SkillModel.findOne({ isActive: true }).lean();
    if (!skill) throw new Error("no skill");
    await createJob({ client: client._id, slug, category: skill.category, skills: [skill._id] });
    const real = async () => ({
      users: await UserModel.collection.find({ isDemo: { $ne: true } }).sort({ _id: 1 }).toArray(),
      jobs: await JobModel.collection.find({ isDemo: { $ne: true } }).sort({ _id: 1 }).toArray(),
      clientProfiles: await ClientProfileModel.collection.find({ isDemo: { $ne: true } }).sort({ _id: 1 }).toArray(),
      subscriptions: await SubscriptionModel.collection.find({ isDemo: { $ne: true } }).sort({ _id: 1 }).toArray(),
      transactions: await TransactionModel.collection.find({ isDemo: { $ne: true } }).sort({ _id: 1 }).toArray(),
    });
    const before = await real();

    const report = await runProductionSeed(options());
    expect(report.status).toBe("seeded");
    expect(await real()).toEqual(before);
    expect(await UserModel.countDocuments({ isDemo: true, username })).toBe(0);
    expect(await JobModel.countDocuments({ isDemo: true, slug })).toBe(0);
    expect(await ClientProfileModel.countDocuments({ isDemo: true, companyName: company })).toBe(0);
    expect(await UserModel.findById(freelancer._id).lean()).toMatchObject({ username, isDemo: false });
  });

  it("make the preflight refuse when one uses the sample email domain", async () => {
    await createUser({ role: "FREELANCER", email: "someone@demo.forge.invalid" });
    const before = await collectionCounts();
    const error = await catchError(runProductionSeed(options()));
    expect(error).toBeInstanceOf(ProductionSeedRefusedError);
    expect((error as ProductionSeedRefusedError).checks.find((check) => !check.passed)?.name).toBe("No real account uses the sample email domain");
    await expect(planProductionSeed(options())).rejects.toBeInstanceOf(ProductionSeedRefusedError);
    expect(await collectionCounts()).toEqual(before);
  });

  it("make the preflight refuse when one carries a demo batch id", async () => {
    const client = await createUser({ role: "CLIENT" });
    const skill = await SkillModel.findOne({ isActive: true }).lean();
    if (!skill) throw new Error("no skill");
    const job = await createJob({ client: client._id, category: skill.category, skills: [skill._id] });
    await JobModel.collection.updateOne({ _id: job._id }, { $set: { demoBatchId: "demo-seed-x" } });
    const error = await catchError(planProductionSeed(options()));
    expect(error).toBeInstanceOf(ProductionSeedRefusedError);
    expect((error as ProductionSeedRefusedError).checks.find((check) => !check.passed)?.name).toBe("No real record carries a demo batch id");
    await expect(runProductionSeed(options())).rejects.toBeInstanceOf(ProductionSeedRefusedError);
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);
    expect(await JobModel.findById(job._id).lean()).toMatchObject({ demoBatchId: "demo-seed-x", isDemo: false });
  });

  it("make a resumed run fail before writing when one has the id of a sample record not stored yet", async () => {
    await catchError(runProductionSeed(options({ test: { quantities: QUANTITIES, interruptAfterDocuments: 150 } })));
    const failed = await DemoMetadataModel.findOne({ profile: "PRODUCTION" }).lean();
    if (!failed?.anchorAt) throw new Error("no production batch");
    // The batch's world as the resume rebuilds it; the run stopped before its messages.
    const world = buildProductionWorld({
      seed: failed.seed,
      batchId: failed.batchId,
      anchor: failed.anchorAt,
      quantities: QUANTITIES,
      taxonomy: await loadTaxonomy(),
      ...(await loadTakenIdentifiers({ excludeBatchId: failed.batchId })),
    });
    expect(world.digest).toBe(failed.worldDigest);
    const sample = world.documents.messages.at(-1);
    if (!sample) throw new Error("no sample message");
    expect(await MessageModel.collection.countDocuments({ _id: sample._id })).toBe(0);
    const real = { _id: sample._id, isDemo: false, demoBatchId: null, body: "A real message." };
    await MessageModel.collection.insertOne(real);
    const before = await collectionCounts();
    const storedBefore = await batchCounts(failed.batchId);

    const refused = await catchError(planProductionSeed(options()));
    expect(refused).toBeInstanceOf(ProductionSeedRefusedError);
    expect((refused as ProductionSeedRefusedError).checks.find((check) => !check.passed)?.details).toContain(`messages record ${sample._id.toHexString()} outside the batch`);
    const error = await catchError(runProductionSeed(options()));
    expect(error).toBeInstanceOf(ProductionSeedFailedError);
    expect((error as Error).message).toMatch(/collides with existing records/);
    expect(await DemoMetadataModel.findOne({ batchId: failed.batchId }).lean()).toMatchObject({ status: "FAILED", attempts: 2 });
    expect(await batchCounts(failed.batchId)).toEqual(storedBefore);
    expect({ ...(await collectionCounts()), auditLogs: 0 }).toEqual({ ...before, auditLogs: 0 });
    expect(await MessageModel.collection.findOne({ _id: sample._id })).toEqual(real);
  });

  it("refuse while development demo data exists", async () => {
    await seedDemoData({ ...QUANTITIES, notifications: 20, anchorDate: TEST_ANCHOR });
    const error = await catchError(planProductionSeed(options()));
    expect(error).toBeInstanceOf(ProductionSeedRefusedError);
    const failed = (error as ProductionSeedRefusedError).checks.find((check) => check.name === "No other demo data");
    expect(failed).toMatchObject({ passed: false, details: expect.stringContaining("pnpm demo:reset") });
    expect(await DemoMetadataModel.countDocuments({ profile: "PRODUCTION" })).toBe(0);
  });
});

describe("full quantities", () => {
  it(
    "seeds the owner's quantities and verifies them",
    async () => {
      const report = await runProductionSeed({ confirmDatabase: databaseName(), actorEmail: owner.email, anchor: TEST_ANCHOR });
      expect(report.status).toBe("seeded");
      expect(report.planned).toMatchObject({
        users: PRODUCTION_SEED_QUANTITIES.freelancers + PRODUCTION_SEED_QUANTITIES.clients,
        freelancerProfiles: 800,
        clientProfiles: 200,
        jobs: 1000,
        proposals: 4000,
        contracts: 500,
        reviews: 500,
        messages: 5000,
        portfolioProjects: 1000,
        notifications: 0,
        subscriptions: 0,
        transactions: 0,
      });
      expect(report.checks.filter((check) => !check.passed)).toEqual([]);
      expectCountsMatchPlan(await batchCounts(report.batchId), report.planned);
    },
    // About 5 seconds on an idle machine; the margin covers a busy full-suite run.
    120_000,
  );
});

