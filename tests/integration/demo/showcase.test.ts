import mongoose from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { ShowcaseLoginPanel } from "@/components/demo/showcase-login-panel";
import { signInAsShowcaseAction } from "@/server/actions/demo";
import { getAuth } from "@/server/auth/auth";
import { AuditLogModel } from "@/server/models/audit-log";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel } from "@/server/models/job";
import { UserModel } from "@/server/models/user";
import { resetDemoData, seedDemoData, verifyDemoData } from "@/server/seed";
import { createPlatformSettings } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { requestFrom } from "../auth/helpers";
import { insertTaxonomy, SMALL_SEED, TEST_ANCHOR } from "./helpers";

setupTestDatabase();

/** A test-only fixture, never a real password. */
const SHOWCASE_PASSWORD = "showcase-fixture-password-0001";
const FREELANCER_EMAIL = "showcase.freelancer@demo.forge.invalid";
const CLIENT_EMAIL = "showcase.client@demo.forge.invalid";

function configureShowcasePassword(): void {
  vi.stubEnv("DEMO_SHOWCASE_PASSWORD", SHOWCASE_PASSWORD);
  resetEnvCache();
}

async function sessionCount(userId: string): Promise<number> {
  const context = await getAuth().$context;
  return (await context.internalAdapter.listSessions(userId)).length;
}

async function credentialAccounts(userIds: mongoose.Types.ObjectId[]): Promise<number> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  return db.collection("accounts").countDocuments({ userId: { $in: [...userIds, ...userIds.map((id) => id.toHexString())] } });
}

beforeEach(async () => {
  await insertTaxonomy();
});

describe("showcase accounts", () => {
  it("are not created without DEMO_SHOWCASE_PASSWORD", async () => {
    const report = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    expect(report.showcase).toBeNull();
    expect(await UserModel.countDocuments({ isShowcase: true })).toBe(0);
    expect(await ShowcaseLoginPanel()).toBeNull();
  });

  it("are created as labelled demo members with a credential login and a lived-in history", async () => {
    configureShowcasePassword();
    const report = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    expect(report.showcase).toEqual({ freelancerEmail: FREELANCER_EMAIL, clientEmail: CLIENT_EMAIL });
    expect(report.counts.users).toBe(SMALL_SEED.freelancers + SMALL_SEED.clients);

    const accounts = await UserModel.find({ isShowcase: true }).sort({ email: 1 }).lean();
    expect(accounts.map((user) => [user.email, user.role])).toEqual([
      [CLIENT_EMAIL, "CLIENT"],
      [FREELANCER_EMAIL, "FREELANCER"],
    ]);
    for (const user of accounts) {
      expect(user).toMatchObject({ isDemo: true, demoBatchId: report.batchId, emailVerified: true, status: "ACTIVE", avatar: null });
      expect(user.onboarding?.completedAt).toBeInstanceOf(Date);
    }
    expect(await credentialAccounts(accounts.map((user) => user._id))).toBe(2);

    const freelancer = accounts.find((user) => user.role === "FREELANCER");
    const client = accounts.find((user) => user.role === "CLIENT");
    if (!freelancer || !client) throw new Error("showcase accounts missing");
    expect(await FreelancerProfileModel.exists({ user: freelancer._id, isDemo: true })).not.toBeNull();
    expect(await ClientProfileModel.exists({ user: client._id, isDemo: true })).not.toBeNull();
    expect(await JobModel.countDocuments({ client: client._id, isDemo: true })).toBeGreaterThan(0);
    expect(await ContractModel.countDocuments({ freelancer: freelancer._id, isDemo: true })).toBeGreaterThan(0);

    const integrity = await verifyDemoData();
    expect(integrity.checks.filter((check) => !check.passed)).toEqual([]);
  });

  it("can sign in only while showcase sign-in is on and the password is configured", async () => {
    configureShowcasePassword();
    await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    const freelancer = await UserModel.findOne({ email: FREELANCER_EMAIL }).lean();
    const client = await UserModel.findOne({ email: CLIENT_EMAIL }).lean();
    if (!freelancer || !client) throw new Error("showcase accounts missing");

    requestFrom("198.51.100.70");
    await createPlatformSettings({ features: { showcaseLogins: false } });
    expect(await signInAsShowcaseAction({ account: "FREELANCER" })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await ShowcaseLoginPanel()).toBeNull();
    expect(await sessionCount(freelancer._id.toHexString())).toBe(0);

    await createPlatformSettings({ features: { showcaseLogins: true } });
    expect(await ShowcaseLoginPanel()).not.toBeNull();
    expect(await signInAsShowcaseAction({ account: "FREELANCER" })).toEqual({ ok: true, data: { redirectTo: "/dashboard" } });
    expect(await signInAsShowcaseAction({ account: "CLIENT" })).toEqual({ ok: true, data: { redirectTo: "/client/dashboard" } });
    expect(await sessionCount(freelancer._id.toHexString())).toBe(1);
    expect(await sessionCount(client._id.toHexString())).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: "demo.showcase_sign_in" })).toBe(2);

    vi.unstubAllEnvs();
    resetEnvCache();
    expect(await signInAsShowcaseAction({ account: "CLIENT" })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN", message: expect.stringMatching(/not set up/) },
    });
    expect(await ShowcaseLoginPanel()).toBeNull();
    expect(await signInAsShowcaseAction({ account: "SOMEONE" as "CLIENT" })).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
  });

  it("are removed by a reset together with their sessions and logins", async () => {
    configureShowcasePassword();
    await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    await createPlatformSettings({ features: { showcaseLogins: true } });
    requestFrom("198.51.100.71");
    expect(await signInAsShowcaseAction({ account: "FREELANCER" })).toMatchObject({ ok: true });
    const ids = (await UserModel.find({ isShowcase: true }).select({ _id: 1 }).lean()).map((user) => user._id);

    const report = await resetDemoData({ confirm: true });
    expect(report.counts.sessions).toBe(1);
    expect(report.counts.accounts).toBe(2);
    expect(await UserModel.countDocuments({ isShowcase: true })).toBe(0);
    expect(await credentialAccounts(ids)).toBe(0);

    const again = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    expect(again.showcase).not.toBeNull();
  });
});
