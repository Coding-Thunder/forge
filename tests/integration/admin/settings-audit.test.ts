import { describe, expect, it } from "vitest";
import { toIstDateInputValue } from "@/lib/format";
import { adminSettingsFormSchema, istDateStart, type AdminSettingsFormInput } from "@/lib/validation/admin";
import { updatePlatformSettingsAction } from "@/server/actions/admin/settings";
import { recordAudit } from "@/server/audit";
import { ConflictError, ForbiddenError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { listAuditLogs, parseAuditLogFilters } from "@/server/services/admin/audit-logs";
import { getAdminSettings, saveAdminSettings, SETTINGS_STALE_MESSAGE } from "@/server/services/admin/settings";
import { getPlatformSettings } from "@/server/services/settings";
import { actorFromUser, createAdminUser, createPlatformSettings, createUser } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { getRevalidatePathCalls } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";

setupTestDatabase();

const PAGE = { page: 1, pageSize: 20 };
const DAY_MS = 24 * 60 * 60 * 1000;

function formInput(expectedVersion: number, monthly = "129", legalReviewed = false): AdminSettingsFormInput {
  return {
    expectedVersion,
    pricing: { monthly, introMonthly: "79", introPeriods: "2", annual: "999" },
    plans: { member: { freelancerProposalsPerMonth: "80", clientOpenJobs: "25" } },
    features: { demoMode: false, showcaseLogins: false, milestonePaymentsMode: "RAZORPAY", withdrawalsEnabled: true, registrationsOpen: true },
    billing: {
      sellerName: "Telos Forge Private Limited",
      sellerAddress: "12 MG Road, Pune 411001",
      gstin: "",
      taxRatePercent: "18",
      pricesIncludeTax: true,
    },
    support: { email: "support@telosforge.in", phone: "" },
    legal: { reviewed: legalReviewed },
  };
}

describe("platform settings", () => {
  it("saves rupee prices as paise, empty details as missing, and bumps the version", async () => {
    await createPlatformSettings();
    const superAdmin = actorFromUser(await createUser({ role: "SUPER_ADMIN", username: null }));
    const before = await getAdminSettings(superAdmin);
    expect(before.canEdit).toBe(true);
    expect(before.readiness.find((item) => item.key === "sellerAddress")?.state).toBe("missing");

    const saved = await saveAdminSettings(superAdmin, adminSettingsFormSchema.parse(formInput(before.settings.version)));

    expect(saved.version).toBe(before.settings.version + 1);
    const settings = await getPlatformSettings();
    expect(settings.pricing).toMatchObject({ monthly: 12_900, introMonthly: 7_900, annual: 99_900 });
    expect(settings.plans.member).toEqual({ freelancerProposalsPerMonth: 80, clientOpenJobs: 25 });
    expect(settings.billing).toMatchObject({ sellerAddress: "12 MG Road, Pune 411001", gstin: null, taxRatePercent: 18 });
    expect(settings.support).toEqual({ email: "support@telosforge.in", phone: null });
    expect(await AuditLogModel.countDocuments({ action: "settings.updated" })).toBe(1);

    const after = await getAdminSettings(superAdmin);
    expect(after.readiness.find((item) => item.key === "sellerAddress")?.state).toBe("done");
    expect(after.readiness.find((item) => item.key === "sellerName")?.state).toBe("done");
  });

  it("records the legal review sign-off in its own audit entry and updates the readiness checklist", async () => {
    await createPlatformSettings();
    const superAdmin = actorFromUser(await createUser({ role: "SUPER_ADMIN", username: null }));
    const opened = await getAdminSettings(superAdmin);
    expect(opened.settings.legal).toEqual({ reviewed: false });
    expect(opened.readiness.find((item) => item.key === "legalReviewed")?.state).toBe("missing");

    const reviewed = await saveAdminSettings(superAdmin, adminSettingsFormSchema.parse(formInput(opened.settings.version, "129", true)));
    expect(reviewed.legal.reviewed).toBe(true);
    expect((await getAdminSettings(superAdmin)).readiness.find((item) => item.key === "legalReviewed")?.state).toBe("done");
    const signOff = await AuditLogModel.find({ action: "settings.legal_review_changed" }).lean();
    expect(signOff).toHaveLength(1);
    expect(signOff[0]?.metadata).toMatchObject({ reviewed: true, version: reviewed.version });
    expect(String(signOff[0]?.actor)).toBe(superAdmin.id);

    // Saving other changes leaves the sign-off alone; withdrawing it is recorded too.
    const repriced = await saveAdminSettings(superAdmin, adminSettingsFormSchema.parse(formInput(reviewed.version, "139", true)));
    expect(await AuditLogModel.countDocuments({ action: "settings.legal_review_changed" })).toBe(1);
    await saveAdminSettings(superAdmin, adminSettingsFormSchema.parse(formInput(repriced.version, "139", false)));
    const entries = await AuditLogModel.find({ action: "settings.legal_review_changed" }).sort({ createdAt: 1, _id: 1 }).lean();
    expect(entries.map((entry) => entry.metadata?.reviewed)).toEqual([true, false]);
    expect((await getPlatformSettings()).legal.reviewed).toBe(false);
  });

  it("lets only a super admin sign off the legal review", async () => {
    await createPlatformSettings();
    const admin = actorFromUser(await createAdminUser());
    const version = (await getPlatformSettings()).version;
    const refused = await catchError(saveAdminSettings(admin, adminSettingsFormSchema.parse(formInput(version, "129", true))));
    expect(refused).toBeInstanceOf(ForbiddenError);
    expect((await getPlatformSettings()).legal.reviewed).toBe(false);
    expect(await AuditLogModel.countDocuments({ action: "settings.legal_review_changed" })).toBe(0);
  });

  it("refuses a save made from an outdated page", async () => {
    await createPlatformSettings();
    const first = actorFromUser(await createUser({ role: "SUPER_ADMIN", username: null }));
    const second = actorFromUser(await createUser({ role: "SUPER_ADMIN", username: null }));
    const opened = (await getAdminSettings(first)).settings.version;

    await saveAdminSettings(second, adminSettingsFormSchema.parse(formInput(opened, "149")));
    const stale = await catchError(saveAdminSettings(first, adminSettingsFormSchema.parse(formInput(opened, "199"))));

    expect(stale).toBeInstanceOf(ConflictError);
    expect((stale as ConflictError).message).toBe(SETTINGS_STALE_MESSAGE);
    expect((await getPlatformSettings()).pricing.monthly).toBe(14_900);
  });

  it("returns the new version from the action and reports a stale version", async () => {
    await createPlatformSettings();
    const owner = await createPasswordUser({ role: "SUPER_ADMIN" });
    await signIn(owner.email);
    const version = (await getPlatformSettings()).version;

    const saved = await updatePlatformSettingsAction(formInput(version));
    expect(saved).toEqual({ ok: true, data: { version: version + 1 }, message: "Settings saved." });
    expect(getRevalidatePathCalls()).toEqual(expect.arrayContaining([{ path: "/", type: "layout" }]));

    const stale = await updatePlatformSettingsAction(formInput(version, "149"));
    expect(stale.ok ? null : stale.error).toMatchObject({ code: "CONFLICT", message: SETTINGS_STALE_MESSAGE });
  });
});

describe("audit log", () => {
  it("filters by actor, action prefix, target account and India dates", async () => {
    const adminUser = await createAdminUser({ email: "ops.admin@forge.test" });
    const admin = actorFromUser(adminUser);
    const other = actorFromUser(await createAdminUser());
    const member = await createUser({ role: "CLIENT", email: "asha.client@forge.test" });
    const memberId = member._id.toHexString();

    await recordAudit({ actor: admin, action: "user.suspended", targetType: "user", targetId: memberId, targetUserId: memberId, metadata: { reason: "Spam" } });
    await recordAudit({ actor: admin, action: "job.removed", targetType: "job", targetId: "job-1", metadata: { reason: "Scam" } });
    await recordAudit({ actor: other, action: "user.reactivated", targetType: "user", targetId: memberId, targetUserId: memberId });
    await recordAudit({ actor: other, action: "settings.updated", targetType: "settings", metadata: { token: "secret-value" } });
    // An entry from five India days ago, 00:30 IST (the driver call bypasses the immutable timestamp).
    const earlierDay = toIstDateInputValue(new Date(Date.now() - 5 * DAY_MS));
    const dayBefore = toIstDateInputValue(new Date(Date.now() - 6 * DAY_MS));
    const earlierStart = istDateStart(earlierDay);
    if (!earlierStart) throw new Error("expected a valid India date");
    await AuditLogModel.collection.updateOne(
      { action: "job.removed" },
      { $set: { createdAt: new Date(earlierStart.getTime() + 30 * 60_000) } },
    );

    const list = async (query: Record<string, string>) =>
      (await listAuditLogs(admin, parseAuditLogFilters(query), PAGE)).items.map((entry) => entry.action);

    expect(await list({ actor: "ops.admin@forge.test" })).toEqual(["user.suspended", "job.removed"]);
    expect(await list({ actor: admin.id })).toEqual(["user.suspended", "job.removed"]);
    expect(await list({ action: "user." })).toEqual(["user.reactivated", "user.suspended"]);
    expect(await list({ target: "asha.client@forge.test" })).toEqual(["user.reactivated", "user.suspended"]);
    expect(await list({ from: earlierDay, to: earlierDay })).toEqual(["job.removed"]);
    expect(await list({ to: dayBefore })).toEqual([]);
    expect(await list({ from: earlierDay })).toHaveLength(4);

    const unknown = await listAuditLogs(admin, parseAuditLogFilters({ actor: "nobody@forge.test" }), PAGE);
    expect(unknown.unknownAccounts).toEqual(["actor"]);
    expect(unknown.total).toBe(0);

    const [settingsEntry] = (await listAuditLogs(admin, parseAuditLogFilters({ action: "settings." }), PAGE)).items;
    expect(settingsEntry?.metadata).toEqual([{ key: "token", value: "[redacted]" }]);
    expect(settingsEntry?.actor?.id).toBe(other.id);
  });
});
