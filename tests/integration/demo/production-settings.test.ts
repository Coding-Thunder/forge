import mongoose from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { ValidationError } from "@/server/errors";
import {
  getPlatformSettings,
  SAMPLE_MARKETPLACE_JUST_SEEDED_MESSAGE,
  SAMPLE_MARKETPLACE_NOT_SEEDED_MESSAGE,
  updatePlatformSettings,
} from "@/server/services/settings";
import { actorFromUser, createDemoMetadata, createPlatformSettings, createUser } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

/**
 * "Show demo data" on a production database (owner decision 2026-12-15): it
 * turns on only once the production marketplace seed has finished a batch;
 * development and test databases are unchanged.
 */

setupTestDatabase();

async function markDatabase(environment: "production" | "development"): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  await db
    .collection<{ _id: string; environment: string; setAt: Date; setBy: string }>("forgeMeta")
    .updateOne({ _id: "environment" }, { $set: { environment, setAt: new Date(), setBy: "test" } }, { upsert: true });
}

async function turnDemoModeOn() {
  const owner = actorFromUser(await createUser({ role: "SUPER_ADMIN", username: null }));
  const { version } = await getPlatformSettings();
  return updatePlatformSettings(owner, { features: { demoMode: true } }, version);
}

beforeEach(async () => {
  await createPlatformSettings({ features: { demoMode: false } });
});

describe("Show demo data on a production database", () => {
  it("stays off until the sample marketplace is seeded", async () => {
    await markDatabase("production");
    const error = await catchError(turnDemoModeOn());
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe(SAMPLE_MARKETPLACE_NOT_SEEDED_MESSAGE);
    expect((error as ValidationError).fieldErrors?.["features.demoMode"]?.[0]).toMatch(/pnpm marketplace:seed-production/);
    expect((await getPlatformSettings()).features.demoMode).toBe(false);

    // Neither a development batch nor an unfinished sample batch counts, however long ago they finished
    // (so the refusal is "not seeded", not the one-minute wait).
    const longAgo = new Date(Date.now() - 2 * 60_000);
    await createDemoMetadata({ status: "COMPLETE", kind: "SEED", finishedAt: longAgo });
    await createDemoMetadata({ batchId: "prod-seed-failed", status: "FAILED", profile: "PRODUCTION", finishedAt: longAgo });
    await expect(turnDemoModeOn()).rejects.toThrow(SAMPLE_MARKETPLACE_NOT_SEEDED_MESSAGE);
    expect((await getPlatformSettings()).features.demoMode).toBe(false);
  });

  it("turns on a minute after the sample marketplace batch completed, and off again at any time", async () => {
    await markDatabase("production");
    const batch = await createDemoMetadata({ batchId: "prod-seed-complete", status: "COMPLETE", profile: "PRODUCTION", finishedAt: new Date() });
    // Servers may still report "no demo data" for a minute (without the sample notices).
    await expect(turnDemoModeOn()).rejects.toThrow(SAMPLE_MARKETPLACE_JUST_SEEDED_MESSAGE);
    await batch.updateOne({ $set: { finishedAt: new Date(Date.now() - 2 * 60_000) } });
    const on = await turnDemoModeOn();
    expect(on.features.demoMode).toBe(true);
    const owner = actorFromUser(await createUser({ role: "SUPER_ADMIN", username: null }));
    const off = await updatePlatformSettings(owner, { features: { demoMode: false } }, on.version);
    expect(off.features.demoMode).toBe(false);
  });

  it("is unchanged on other databases", async () => {
    expect((await turnDemoModeOn()).features.demoMode).toBe(true);
    await createPlatformSettings({ features: { demoMode: false } });
    await markDatabase("development");
    expect((await turnDemoModeOn()).features.demoMode).toBe(true);
  });
});
