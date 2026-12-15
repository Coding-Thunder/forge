import mongoose from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { ProductionSafetyError } from "@/server/db/safety";
import { CategoryModel } from "@/server/models/category";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { JobModel } from "@/server/models/job";
import { SkillModel } from "@/server/models/skill";
import { UserModel } from "@/server/models/user";
import {
  generateAdditionalDemoData,
  prepareDemoGenerate,
  prepareDemoSeed,
  resetDemoData,
  seedDemoData,
  verifyDemoData,
} from "@/server/seed";
import { setupTestDatabase } from "../../helpers/db";
import { insertTaxonomy, SMALL_SEED, TEST_ANCHOR } from "./helpers";

setupTestDatabase();

beforeEach(async () => {
  await insertTaxonomy();
});

async function markDatabase(environment: "production" | "development"): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  await db
    .collection<{ _id: string; environment: string; setAt: Date; setBy: string }>("forgeMeta")
    .updateOne({ _id: "environment" }, { $set: { environment, setAt: new Date(), setBy: "test" } }, { upsert: true });
}

/** A complete production environment made of test fixtures (never real values). */
function stubProductionEnv(): void {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("APP_URL", "https://forge.example.test");
  vi.stubEnv("EMAIL_TRANSPORT", "resend");
  vi.stubEnv("RESEND_API_KEY", "re_test_fixture_not_a_key");
  vi.stubEnv("STORAGE_DRIVER", "s3");
  vi.stubEnv("S3_PUBLIC_URL", "https://files.forge.example.test");
  vi.stubEnv("S3_BUCKET", "forge-test-fixture");
  vi.stubEnv("S3_ACCESS_KEY", "fixture-access-key");
  vi.stubEnv("S3_SECRET_KEY", "fixture-secret-key");
  vi.stubEnv("FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION", "false");
  resetEnvCache();
}

async function expectEveryDestructiveOperationRefused(reason: RegExp): Promise<void> {
  await expect(seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR })).rejects.toThrow(ProductionSafetyError);
  await expect(seedDemoData({ ...SMALL_SEED })).rejects.toThrow(reason);
  await expect(prepareDemoSeed({ ...SMALL_SEED })).rejects.toThrow(ProductionSafetyError);
  await expect(generateAdditionalDemoData({ jobs: 3, clients: 1 })).rejects.toThrow(ProductionSafetyError);
  await expect(prepareDemoGenerate({ jobs: 3, clients: 1 })).rejects.toThrow(ProductionSafetyError);
  await expect(resetDemoData({ confirm: true })).rejects.toThrow(ProductionSafetyError);
}

describe("production-data guards", () => {
  it("refuse seed, generate and reset on a database marked as production, before writing anything", async () => {
    await markDatabase("production");
    await expectEveryDestructiveOperationRefused(/marked as production/);
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);
    expect(await UserModel.countDocuments({})).toBe(0);
  });

  it("leave existing demo data alone when the database is later marked as production", async () => {
    const seeded = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    await markDatabase("production");
    await expect(resetDemoData({ confirm: true })).rejects.toThrow(ProductionSafetyError);
    expect(await JobModel.countDocuments({ isDemo: true })).toBe(SMALL_SEED.jobs);
    expect(await DemoMetadataModel.findOne({ batchId: seeded.batchId }).lean()).toMatchObject({ status: "COMPLETE" });
    // Verify only reads, so it still runs.
    expect((await verifyDemoData()).ok).toBe(true);
  });

  it("refuse seed, generate and reset when the server runs in production mode", async () => {
    stubProductionEnv();
    await expectEveryDestructiveOperationRefused(/production mode/);
    vi.unstubAllEnvs();
    resetEnvCache();
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);
    expect(await UserModel.countDocuments({})).toBe(0);
  });

  it("allow a local database marked as development", async () => {
    await markDatabase("development");
    const report = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    expect(report.counts.jobs).toBe(SMALL_SEED.jobs);
  });
});

describe("failed batches", () => {
  it("mark the batch FAILED, remove what it wrote and release the lock", async () => {
    await Promise.all([CategoryModel.deleteMany({}), SkillModel.deleteMany({})]);
    await expect(seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR })).rejects.toThrow(/taxonomy/);
    const failed = await DemoMetadataModel.findOne({}).lean();
    expect(failed).toMatchObject({ kind: "SEED", status: "FAILED", lock: null });
    expect(failed?.error).toMatch(/taxonomy/);
    expect(await UserModel.countDocuments({ isDemo: true })).toBe(0);

    await insertTaxonomy();
    const report = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    expect(report.counts.users).toBe(SMALL_SEED.freelancers + SMALL_SEED.clients);
  });

  it("fail a batch whose process stopped and let the next seed run", async () => {
    const prepared = await prepareDemoSeed({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    await expect(seedDemoData({ ...SMALL_SEED })).rejects.toThrow(/Another demo data batch is running/);
    const longAgo = new Date(Date.now() - 60 * 60 * 1000);
    await DemoMetadataModel.updateOne({ batchId: prepared.batchId }, { $set: { heartbeatAt: longAgo, startedAt: longAgo } });

    const report = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    expect(report.batchId).not.toBe(prepared.batchId);
    expect(await DemoMetadataModel.findOne({ batchId: prepared.batchId }).lean()).toMatchObject({ status: "FAILED", lock: null });
  });

  it("run a prepared batch with the quantities it recorded", async () => {
    const prepared = await prepareDemoSeed({ ...SMALL_SEED, jobs: 30, anchorDate: TEST_ANCHOR });
    const report = await seedDemoData({ batchId: prepared.batchId });
    expect(report.batchId).toBe(prepared.batchId);
    expect(report.counts.jobs).toBe(30);
    expect(report.anchorAt).toBe(TEST_ANCHOR.toISOString());
    await expect(seedDemoData({ batchId: prepared.batchId })).rejects.toThrow(/no longer waiting/);
  });
});
