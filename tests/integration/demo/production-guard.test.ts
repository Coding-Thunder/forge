import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { assertProductionSeedTarget, ProductionSafetyError } from "@/server/db/safety";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { UserModel } from "@/server/models/user";
import { planProductionSeed, runProductionSeed } from "@/server/seed/production";
import { setupTestDatabase } from "../../helpers/db";

/**
 * The guard of the production marketplace seed (`assertProductionSeedTarget`,
 * src/server/db/safety.ts): --confirm-database must name the connected
 * database; a production process seeds only a database marked production;
 * any other process only a local database marked development (a rehearsal)
 * or, under NODE_ENV=test, its own unmarked forge_test_* database.
 */

setupTestDatabase();

function databaseName(): string {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  return db.databaseName;
}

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

describe("assertProductionSeedTarget", () => {
  it("accepts the unmarked ephemeral test database under NODE_ENV=test", async () => {
    const name = databaseName();
    const target = await assertProductionSeedTarget({ confirmDatabase: name });
    expect(target).toMatchObject({ mode: "test", database: name });
    expect(target.target).toContain(name);
    expect(target.target).not.toContain("@");
  });

  it("refuses a --confirm-database that names another database, in every mode", async () => {
    await expect(assertProductionSeedTarget({ confirmDatabase: "forge" })).rejects.toThrow(ProductionSafetyError);
    await expect(assertProductionSeedTarget({ confirmDatabase: "forge" })).rejects.toThrow(/--confirm-database names "forge", but the connected database is/);
    await expect(assertProductionSeedTarget({ confirmDatabase: "" })).rejects.toThrow(ProductionSafetyError);
    await markDatabase("development");
    await expect(assertProductionSeedTarget({ confirmDatabase: `${databaseName()}x` })).rejects.toThrow(ProductionSafetyError);
  });

  it("treats a local database marked development as a rehearsal", async () => {
    await markDatabase("development");
    await expect(assertProductionSeedTarget({ confirmDatabase: databaseName() })).resolves.toMatchObject({ mode: "rehearsal" });
  });

  it("refuses a database marked production outside a production process", async () => {
    await markDatabase("production");
    await expect(assertProductionSeedTarget({ confirmDatabase: databaseName() })).rejects.toThrow(/marked as production, and this is not a production process/);
  });

  it("refuses an unmarked database that is not an ephemeral test database", async () => {
    vi.stubEnv("NODE_ENV", "development");
    resetEnvCache();
    await expect(assertProductionSeedTarget({ confirmDatabase: databaseName() })).rejects.toThrow(/not marked as a development database/);
  });

  it("in a production process, accepts only a database marked production", async () => {
    const name = databaseName();
    stubProductionEnv();
    await expect(assertProductionSeedTarget({ confirmDatabase: name })).rejects.toThrow(/not marked as production yet/);
    await markDatabase("development");
    await expect(assertProductionSeedTarget({ confirmDatabase: name })).rejects.toThrow(/marked as a development database/);
    await markDatabase("production");
    await expect(assertProductionSeedTarget({ confirmDatabase: name })).resolves.toMatchObject({ mode: "production", database: name });
    await expect(assertProductionSeedTarget({ confirmDatabase: "forge" })).rejects.toThrow(ProductionSafetyError);
  });

  it("runs before the seed reads or writes anything", async () => {
    await expect(planProductionSeed({ confirmDatabase: "forge" })).rejects.toThrow(ProductionSafetyError);
    await expect(runProductionSeed({ confirmDatabase: "forge", actorEmail: "owner@forge.test" })).rejects.toThrow(ProductionSafetyError);
    await markDatabase("production");
    await expect(runProductionSeed({ confirmDatabase: databaseName(), actorEmail: "owner@forge.test" })).rejects.toThrow(ProductionSafetyError);
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);
    expect(await UserModel.countDocuments({})).toBe(0);
  });

  it("accepts test options only under NODE_ENV=test", async () => {
    vi.stubEnv("NODE_ENV", "development");
    resetEnvCache();
    await markDatabase("development");
    const options = { confirmDatabase: databaseName(), test: { quantities: { freelancers: 2, clients: 1, jobs: 1, proposals: 1, contracts: 0, reviews: 0, messages: 0, portfolioProjects: 0, notifications: 0 } } };
    await expect(planProductionSeed(options)).rejects.toThrow(/test options are only accepted under NODE_ENV=test/);
    vi.unstubAllEnvs();
    resetEnvCache();
    // Under NODE_ENV=test they still need the ephemeral test database (not a rehearsal database).
    await expect(planProductionSeed(options)).rejects.toThrow(/test options are only accepted on an ephemeral test database/);
  });
});
