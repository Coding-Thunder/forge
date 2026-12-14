import mongoose from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { RESET_CONFIRMATION_TEXT } from "@/components/demo/schemas";
import { generateDemoDataAction, resetDemoDataAction, startDemoSeedAction, verifyDemoDataAction } from "@/server/actions/demo";
import { AuditLogModel } from "@/server/models/audit-log";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { JobModel } from "@/server/models/job";
import { seedDemoData } from "@/server/seed";
import { setupTestDatabase } from "../../helpers/db";
import { flushAfterTasks, getRevalidatedPaths } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";
import { insertTaxonomy, SMALL_SEED, TEST_ANCHOR } from "./helpers";

setupTestDatabase();

beforeEach(async () => {
  await insertTaxonomy();
});

async function signInAsAdmin(): Promise<string> {
  const admin = await createPasswordUser({ role: "ADMIN" });
  await signIn(admin.email);
  return admin.userId;
}

describe("admin demo-data actions", () => {
  it("are refused to members without admin.demo.manage", async () => {
    const member = await createPasswordUser({ role: "CLIENT" });
    await signIn(member.email);
    expect(await verifyDemoDataAction({})).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await startDemoSeedAction({})).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await resetDemoDataAction({ confirmation: RESET_CONFIRMATION_TEXT })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);
  });

  it("refuse a second seed and generate a batch in the background with an audit trail", async () => {
    const adminId = await signInAsAdmin();
    await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });

    expect(await startDemoSeedAction({})).toMatchObject({ ok: false, error: { code: "CONFLICT", message: expect.stringMatching(/already seeded/) } });

    const invalid = await generateDemoDataAction({ jobs: "0", freelancers: "0", clients: "0" });
    expect(invalid).toMatchObject({ ok: false, error: { code: "VALIDATION" } });

    const started = await generateDemoDataAction({ jobs: "6", freelancers: "3", clients: "2" });
    expect(started).toMatchObject({ ok: true, message: expect.stringMatching(/Generating started/) });
    if (!started.ok) throw new Error("generate did not start");
    await flushAfterTasks();

    const batch = await DemoMetadataModel.findOne({ batchId: started.data.batchId }).lean();
    expect(batch).toMatchObject({ kind: "GENERATE", status: "COMPLETE", quantities: { jobs: 6, freelancers: 3, clients: 2 } });
    expect(batch?.createdBy?.toHexString()).toBe(adminId);
    expect(await JobModel.countDocuments({ demoBatchId: started.data.batchId })).toBe(6);
    expect(await AuditLogModel.countDocuments({ action: "demo.generate_started", targetId: started.data.batchId })).toBe(1);
    const completed = await AuditLogModel.findOne({ action: "demo.generate", targetId: started.data.batchId }).lean();
    expect(completed?.actor?.toHexString()).toBe(adminId);
    expect(getRevalidatedPaths()).toContain("/admin/demo-data");
  });

  it("verify and reset, which needs the typed confirmation", async () => {
    await signInAsAdmin();
    await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });

    const verified = await verifyDemoDataAction({});
    expect(verified).toMatchObject({ ok: true, data: { ok: true } });
    expect(await AuditLogModel.countDocuments({ action: "demo.verify" })).toBe(1);

    expect(await resetDemoDataAction({ confirmation: "reset demo data" })).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    expect(await JobModel.countDocuments({ isDemo: true })).toBe(SMALL_SEED.jobs);

    const reset = await resetDemoDataAction({ confirmation: RESET_CONFIRMATION_TEXT });
    expect(reset).toMatchObject({ ok: true, message: expect.stringMatching(/^Demo data reset\. [\d,]+ records removed\.$/) });
    expect(await JobModel.countDocuments({ isDemo: true })).toBe(0);
    expect(await AuditLogModel.countDocuments({ action: "demo.reset" })).toBe(1);
  });

  it("start nothing on a database marked as production", async () => {
    await signInAsAdmin();
    const db = mongoose.connection.db;
    if (!db) throw new Error("not connected");
    await db
      .collection<{ _id: string; environment: string; setAt: Date; setBy: string }>("forgeMeta")
      .updateOne({ _id: "environment" }, { $set: { environment: "production", setAt: new Date(), setBy: "test" } }, { upsert: true });

    expect(await startDemoSeedAction({})).toMatchObject({ ok: false, error: { code: "FORBIDDEN", message: expect.stringMatching(/marked as production/) } });
    expect(await generateDemoDataAction({ jobs: "1", freelancers: "0", clients: "1" })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await resetDemoDataAction({ confirmation: RESET_CONFIRMATION_TEXT })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await DemoMetadataModel.countDocuments({})).toBe(0);
    // Verify only reads.
    expect(await verifyDemoDataAction({})).toMatchObject({ ok: true });
  });
});
