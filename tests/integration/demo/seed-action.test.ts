// What: the "Seed demo data" action's success path: the batch it prepares records the default quantities, it is audited, and the background seed gets that batch.
// Inputs: the Vitest database (allowed by the destructive-operation guard, which stays real); an admin account; the background seed replaced by a spy so the full default seed does not run here.
// Outputs: assertions only.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { startDemoSeedAction } from "@/server/actions/demo";
import { AuditLogModel } from "@/server/models/audit-log";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { DEFAULT_SEED_QUANTITIES, seedDemoData } from "@/server/seed";
import { setupTestDatabase } from "../../helpers/db";
import { flushAfterTasks, getRevalidatedPaths } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";
import { insertTaxonomy } from "./helpers";

// Only the background run is replaced: preparing the batch, the guard and the audit entry are real.
vi.mock("@/server/seed", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/seed")>();
  return { ...actual, seedDemoData: vi.fn(async () => undefined) };
});

setupTestDatabase();

beforeEach(async () => {
  vi.mocked(seedDemoData).mockClear();
  await insertTaxonomy();
});

describe("Seed demo data", () => {
  it("pins the default quantities (F10)", () => {
    expect(DEFAULT_SEED_QUANTITIES).toEqual({
      freelancers: 800,
      clients: 200,
      jobs: 1000,
      proposals: 4000,
      contracts: 500,
      reviews: 500,
      messages: 5000,
      portfolioProjects: 1000,
      notifications: 2000,
    });
  });

  it("prepares a seed batch with the default quantities, audits it and runs the seed in the background", async () => {
    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);

    const started = await startDemoSeedAction({});
    expect(started).toMatchObject({ ok: true, message: "Seeding started. Progress shows on this page." });
    if (!started.ok) throw new Error("the seed did not start");
    await flushAfterTasks();

    const batch = await DemoMetadataModel.findOne({ batchId: started.data.batchId }).lean();
    expect(batch).toMatchObject({ kind: "SEED", quantities: { ...DEFAULT_SEED_QUANTITIES } });
    expect(batch?.createdBy?.toHexString()).toBe(admin.userId);
    expect(await AuditLogModel.countDocuments({ action: "demo.seed_started", targetId: started.data.batchId })).toBe(1);
    expect(seedDemoData).toHaveBeenCalledTimes(1);
    expect(seedDemoData).toHaveBeenCalledWith({ batchId: started.data.batchId, actorId: admin.userId });
    expect(getRevalidatedPaths()).toContain("/admin/demo-data");
  });
});
