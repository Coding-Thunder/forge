import { describe, expect, it, vi } from "vitest";
import { PLATFORM_SETTINGS_DEFAULTS } from "@/lib/domain/platform-settings";
import { resetEnvCache } from "@/lib/env";
import { markDatabaseEnvironment } from "@/server/db/safety";
import { ConflictError, ForbiddenError, ValidationError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { PlatformSettingsModel } from "@/server/models/platform-settings";
import {
  ensurePlatformSettingsDocument,
  getPlatformSettings,
  removeRetiredPlanSettings,
  updatePlatformSettings,
} from "@/server/services/settings";
import { createActor, createPlatformSettings } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

setupTestDatabase();

const superAdmin = () => createActor({ role: "SUPER_ADMIN", username: null });

/** A complete production environment made of test fixtures (never real values). */
function stubProductionServer(): void {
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

describe("getPlatformSettings", () => {
  it("creates the global document with the documented defaults on first read", async () => {
    expect(await PlatformSettingsModel.countDocuments()).toBe(0);
    const settings = await getPlatformSettings();
    expect(settings).toMatchObject({ ...PLATFORM_SETTINGS_DEFAULTS, version: 1, updatedBy: null });
    expect(settings.updatedAt).toEqual(expect.any(String));
    expect(await PlatformSettingsModel.countDocuments()).toBe(1);
  });

  it("creates exactly one document when many requests race", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => ensurePlatformSettingsDocument()));
    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(await PlatformSettingsModel.countDocuments()).toBe(1);
  });

  it("starts a production database with demo mode off (pnpm db:init marks it production first)", async () => {
    await markDatabaseEnvironment("production", "test");
    expect(await ensurePlatformSettingsDocument()).toEqual({ created: true, demoMode: false });
    const settings = await getPlatformSettings();
    expect(settings.features.demoMode).toBe(false);
    expect(settings.features.showcaseLogins).toBe(false);
    expect(settings.pricing).toEqual(PLATFORM_SETTINGS_DEFAULTS.pricing);
  });

  it("starts with demo mode off when a production server creates the document", async () => {
    stubProductionServer();
    try {
      expect(await ensurePlatformSettingsDocument()).toEqual({ created: true, demoMode: false });
    } finally {
      vi.unstubAllEnvs();
      resetEnvCache();
    }
    expect((await getPlatformSettings()).features.demoMode).toBe(false);
  });

  it("keeps the documented default (demo mode on) for a development database", async () => {
    expect(await ensurePlatformSettingsDocument()).toEqual({ created: true, demoMode: true });
    expect(await ensurePlatformSettingsDocument()).toEqual({ created: false, demoMode: null });
  });

  it("serves later reads from the cache and returns a frozen object", async () => {
    const first = await getPlatformSettings();
    await PlatformSettingsModel.updateOne({ key: "global" }, { $set: { "pricing.monthly": 12345 } });
    const second = await getPlatformSettings();
    expect(second).toBe(first);
    expect(second.pricing.monthly).toBe(9900);
    expect(Object.isFrozen(second.pricing)).toBe(true);
  });

  it("fills fields missing from an older document with defaults", async () => {
    await PlatformSettingsModel.collection.insertOne({ key: "global", version: 3, pricing: { monthly: 10900 } });
    const settings = await getPlatformSettings();
    expect(settings.version).toBe(3);
    expect(settings.pricing).toEqual({ ...PLATFORM_SETTINGS_DEFAULTS.pricing, monthly: 10900 });
    expect(settings.features).toEqual(PLATFORM_SETTINGS_DEFAULTS.features);
  });
});

describe("updatePlatformSettings", () => {
  it("applies a patch, bumps the version, audits the change and refreshes the cache", async () => {
    const { actor } = await superAdmin();
    const before = await getPlatformSettings();
    const updated = await updatePlatformSettings(
      actor,
      { pricing: { monthly: 10900 }, features: { demoMode: false } },
      before.version,
    );
    expect(updated.version).toBe(before.version + 1);
    expect(updated.pricing.monthly).toBe(10900);
    expect(updated.features.demoMode).toBe(false);
    expect(updated.updatedBy).toBe(actor.id);
    expect(await getPlatformSettings()).toMatchObject({ version: updated.version, pricing: { monthly: 10900 } });

    const audit = await AuditLogModel.findOne({ action: "settings.updated" }).lean();
    expect(audit).toMatchObject({ actorRole: "SUPER_ADMIN", targetType: "platformSettings", targetId: "global" });
    expect(audit?.actor?.toHexString()).toBe(actor.id);
    expect(audit?.metadata).toEqual({
      changes: [
        { field: "pricing.monthly", from: 9900, to: 10900 },
        { field: "features.demoMode", from: true, to: false },
      ],
      version: 2,
    });
  });

  it("rejects a stale version without writing anything", async () => {
    const { actor } = await superAdmin();
    const { version } = await getPlatformSettings();
    await updatePlatformSettings(actor, { plans: { member: { clientOpenJobs: 3 } } }, version);
    const error = await catchError(updatePlatformSettings(actor, { pricing: { annual: 89900 } }, version));
    expect(error).toBeInstanceOf(ConflictError);
    const stored = await PlatformSettingsModel.findOne({ key: "global" }).lean();
    expect(stored?.pricing.annual).toBe(79900);
    expect(stored?.version).toBe(version + 1);
    expect(await AuditLogModel.countDocuments({ action: "settings.updated" })).toBe(1);
  });

  it("lets exactly one of two concurrent editors win", async () => {
    const { actor } = await superAdmin();
    const { version } = await getPlatformSettings();
    const results = await Promise.allSettled([
      updatePlatformSettings(actor, { pricing: { monthly: 11900 } }, version),
      updatePlatformSettings(actor, { pricing: { monthly: 12900 } }, version),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect(rejected?.status === "rejected" ? rejected.reason : null).toBeInstanceOf(ConflictError);
    expect((await PlatformSettingsModel.findOne({ key: "global" }).lean())?.version).toBe(version + 1);
  });

  it.each(["ADMIN", "CLIENT", "FREELANCER"] as const)("is forbidden for %s", async (role) => {
    const { actor } = await createActor({ role });
    const { version } = await getPlatformSettings();
    expect(await catchError(updatePlatformSettings(actor, { features: { demoMode: false } }, version))).toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("returns field errors for invalid input", async () => {
    const { actor } = await superAdmin();
    const { version } = await getPlatformSettings();
    const error = await catchError(
      updatePlatformSettings(actor, { pricing: { monthly: 50 }, billing: { gstin: "bad" } }, version),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toMatchObject({ fieldErrors: { "pricing.monthly": [expect.any(String)], "billing.gstin": [expect.any(String)] } });
  });

  it("checks rules that span several fields", async () => {
    const { actor } = await superAdmin();
    const { version } = await getPlatformSettings();
    const error = await catchError(updatePlatformSettings(actor, { pricing: { introMonthly: 20000 } }, version));
    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toMatchObject({ fieldErrors: { "pricing.introMonthly": [expect.any(String)] } });
  });

  it("rejects a missing or invalid version", async () => {
    const { actor } = await superAdmin();
    expect(await catchError(updatePlatformSettings(actor, {}, 0))).toBeInstanceOf(ValidationError);
    expect(await catchError(updatePlatformSettings(actor, {}, Number.NaN))).toBeInstanceOf(ValidationError);
  });

  it("treats a patch that changes nothing as a no-op", async () => {
    const { actor } = await superAdmin();
    const { version } = await getPlatformSettings();
    const result = await updatePlatformSettings(actor, { pricing: { monthly: 9900 } }, version);
    expect(result.version).toBe(version);
    expect(await AuditLogModel.countDocuments()).toBe(0);
  });

  it("sees values written by the test factory", async () => {
    await createPlatformSettings({ features: { withdrawalsEnabled: true } });
    expect((await getPlatformSettings()).features.withdrawalsEnabled).toBe(true);
  });
});

describe("removeRetiredPlanSettings", () => {
  it("drops the free/premium limits of older databases and fills in the member limits once", async () => {
    await PlatformSettingsModel.collection.insertOne({
      key: "global",
      pricing: { ...PLATFORM_SETTINGS_DEFAULTS.pricing },
      plans: {
        free: { freelancerProposalsPerMonth: 10, clientOpenJobs: 2 },
        premium: { freelancerProposalsPerMonth: 60, clientOpenJobs: 20 },
      },
      version: 4,
    });
    expect(await removeRetiredPlanSettings()).toEqual({ retiredPlansRemoved: true, memberLimitsAdded: true });
    const stored = await PlatformSettingsModel.collection.findOne({ key: "global" });
    expect(stored?.plans).toEqual({ member: PLATFORM_SETTINGS_DEFAULTS.plans.member });
    expect(stored?.version).toBe(4);
    expect(await removeRetiredPlanSettings()).toEqual({ retiredPlansRemoved: false, memberLimitsAdded: false });
    expect((await getPlatformSettings()).plans).toEqual(PLATFORM_SETTINGS_DEFAULTS.plans);
  });

  it("keeps member limits a Super Admin already set", async () => {
    await createPlatformSettings({ plans: { member: { clientOpenJobs: 7 } } });
    expect(await removeRetiredPlanSettings()).toEqual({ retiredPlansRemoved: false, memberLimitsAdded: false });
    expect((await getPlatformSettings()).plans.member.clientOpenJobs).toBe(7);
  });
});
