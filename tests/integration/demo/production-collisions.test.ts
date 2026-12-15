import { beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { env } from "@/lib/env";
import { ClientProfileModel } from "@/server/models/client-profile";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { JobModel } from "@/server/models/job";
import { SkillModel } from "@/server/models/skill";
import { UserModel, type UserDocument } from "@/server/models/user";
import type { SeedQuantities } from "@/server/seed";
import { DEMO_COLLECTIONS } from "@/server/seed/collections";
import { loadTakenIdentifiers } from "@/server/seed/context";
import { planProductionSeed, ProductionSeedFailedError, ProductionSeedRefusedError, runProductionSeed, type ProductionSeedOptions } from "@/server/seed/production";
import { buildProductionWorld } from "@/server/seed/production-world";
import { loadTaxonomy } from "@/server/seed/taxonomy";
import { createClientProfile, createJob, createPlatformSettings, createUser } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { insertTaxonomy, TEST_ANCHOR } from "./helpers";

/**
 * The production marketplace seed's collision check (src/server/seed/production.ts),
 * which runs right before writing because real members can take an identifier
 * after the world was built from the identifiers in use. The snapshot is made
 * stale on purpose: `loadTakenIdentifiers` returns the identifiers from before
 * the real records were created. The dry run then refuses, the run fails
 * before writing anything (the batch is FAILED, nothing is deleted or
 * changed), and the next run, with a current snapshot, builds around them.
 */

vi.mock("@/server/seed/context", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/seed/context")>();
  return { ...actual, loadTakenIdentifiers: vi.fn(actual.loadTakenIdentifiers) };
});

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

type TakenSnapshot = Awaited<ReturnType<typeof loadTakenIdentifiers>>;

let owner: UserDocument;

function databaseName(): string {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  return db.databaseName;
}

function options(overrides: Partial<ProductionSeedOptions> = {}): ProductionSeedOptions & { actorEmail: string } {
  return { confirmDatabase: databaseName(), actorEmail: owner.email, anchor: TEST_ANCHOR, test: { quantities: QUANTITIES }, ...overrides };
}

/** A fresh copy: building a world adds every identifier it uses to the sets it is given. */
function copyOf(snapshot: TakenSnapshot): TakenSnapshot {
  return {
    taken: { emails: new Set(snapshot.taken.emails), usernames: new Set(snapshot.taken.usernames), companyNames: new Set(snapshot.taken.companyNames) },
    takenSlugs: new Set(snapshot.takenSlugs),
  };
}

/** Every real account, job and client profile, field by field. */
async function realRecords() {
  return {
    users: await UserModel.collection.find({ isDemo: { $ne: true } }).sort({ _id: 1 }).toArray(),
    jobs: await JobModel.collection.find({ isDemo: { $ne: true } }).sort({ _id: 1 }).toArray(),
    clientProfiles: await ClientProfileModel.collection.find({ isDemo: { $ne: true } }).sort({ _id: 1 }).toArray(),
  };
}

async function batchTotal(batchId: string): Promise<number> {
  const counts = await Promise.all(DEMO_COLLECTIONS.map((entry) => entry.model.collection.countDocuments({ demoBatchId: batchId })));
  return counts.reduce((sum, count) => sum + count, 0);
}

beforeEach(async () => {
  // The real `loadTakenIdentifiers` unless a test makes the snapshot stale.
  vi.mocked(loadTakenIdentifiers).mockReset();
  await insertTaxonomy();
  await createPlatformSettings({ features: { demoMode: false, showcaseLogins: false } });
  owner = await createUser({ role: "SUPER_ADMIN", username: null });
});

describe("collisions found right before writing", () => {
  it("refuse the dry run and fail the run without writing or changing anything; the next run builds around them", async () => {
    // The identifiers in use when the world is built, and the world they give...
    const stale = await loadTakenIdentifiers();
    const predicted = buildProductionWorld({
      seed: env().DEMO_SEED,
      batchId: "prod-seed-prediction",
      anchor: TEST_ANCHOR,
      quantities: QUANTITIES,
      taxonomy: await loadTaxonomy(),
      ...copyOf(stale),
    }).documents;
    const username = predicted.users[0]?.username ?? "";
    const slug = predicted.jobs[0]?.slug ?? "";
    const company = predicted.clientProfiles.find((profile) => profile.companyName)?.companyName ?? "";
    expect([username, slug, company].every(Boolean)).toBe(true);

    // ...then real members take three of them before the seed writes.
    const freelancer = await createUser({ role: "FREELANCER", username });
    const client = await createUser({ role: "CLIENT" });
    await createClientProfile({ user: client._id, companyName: company });
    const skill = await SkillModel.findOne({ isActive: true }).lean();
    if (!skill) throw new Error("no skill");
    await createJob({ client: client._id, slug, category: skill.category, skills: [skill._id] });
    const before = await realRecords();
    vi.mocked(loadTakenIdentifiers).mockImplementation(async () => copyOf(stale));

    const refused = await catchError(planProductionSeed(options()));
    expect(refused).toBeInstanceOf(ProductionSeedRefusedError);
    const failedChecks = (refused as ProductionSeedRefusedError).checks.filter((check) => !check.passed);
    expect(failedChecks.map((check) => check.name)).toEqual(["No collisions with existing records"]);
    expect(failedChecks[0]?.details).toContain(`account ${freelancer._id.toHexString()} already uses a sample username`);
    expect(failedChecks[0]?.details).toMatch(/already uses a sample slug/);
    expect(failedChecks[0]?.details).toMatch(/already uses a sample company name/);
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);

    const error = await catchError(runProductionSeed(options()));
    expect(error).toBeInstanceOf(ProductionSeedFailedError);
    expect((error as Error).message).toMatch(/collides with existing records/);
    const failed = await DemoMetadataModel.findOne({ profile: "PRODUCTION" }).lean();
    if (!failed) throw new Error("no production batch");
    expect(failed).toMatchObject({ status: "FAILED", lock: null, attempts: 1 });
    expect(await batchTotal(failed.batchId)).toBe(0);
    expect(await realRecords()).toEqual(before);

    // With the identifiers in use now, the world avoids them; nothing of the batch was stored, so this attempt records its world.
    vi.mocked(loadTakenIdentifiers).mockReset();
    const resumed = await runProductionSeed(options());
    expect(resumed).toMatchObject({ status: "seeded", resumed: true, batchId: failed.batchId, attempt: 2 });
    expect(resumed.digest).not.toBe(failed.worldDigest);
    expect(await realRecords()).toEqual(before);
    expect(await UserModel.countDocuments({ isDemo: true, username })).toBe(0);
    expect(await JobModel.countDocuments({ isDemo: true, slug })).toBe(0);
    expect(await ClientProfileModel.countDocuments({ isDemo: true, companyName: company })).toBe(0);
  });
});
