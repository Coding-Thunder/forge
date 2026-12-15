import { describe, expect, it } from "vitest";
import { adminSettingsFormSchema } from "@/lib/validation/admin";
import { changeUserRoleAction, grantMembershipAction } from "@/server/actions/admin/users";
import { viewPayoutDetailsAction } from "@/server/actions/admin/payments";
import { updatePlatformSettingsAction } from "@/server/actions/admin/settings";
import type { Actor } from "@/server/auth/viewer";
import { ForbiddenError } from "@/server/errors";
import { listAuditLogs, listUserAuditEntries, parseAuditLogFilters } from "@/server/services/admin/audit-logs";
import { getAdminDispute, listAdminDisputes, parseAdminDisputeFilters } from "@/server/services/admin/disputes";
import { listAdminJobs, moderateJob, parseAdminJobFilters } from "@/server/services/admin/jobs";
import {
  listAdminContracts,
  listAdminProposals,
  parseAdminContractFilters,
  parseAdminProposalFilters,
} from "@/server/services/admin/oversight";
import {
  getAdminTransaction,
  getPaymentConfiguration,
  listAdminTransactions,
  listAdminWithdrawals,
  listWebhookEvents,
  parseAdminTransactionFilters,
  parseAdminWithdrawalFilters,
} from "@/server/services/admin/payments";
import {
  countOpenReports,
  handleReport,
  listAdminReports,
  listContactMessages,
  markContactMessageHandled,
  parseAdminReportFilters,
} from "@/server/services/admin/reports";
import { listAdminPortfolioProjects, moderatePortfolioProject } from "@/server/services/admin/portfolio";
import { listAdminUserReviews, moderateReview } from "@/server/services/admin/reviews";
import { getAdminSettings, saveAdminSettings } from "@/server/services/admin/settings";
import { getActiveMembersSummary, listAdminSubscriptions, parseAdminSubscriptionFilters } from "@/server/services/admin/subscriptions";
import {
  changeUserRole,
  changeUserStatus,
  getAdminUserDetail,
  listAdminUsers,
  parseAdminUserFilters,
  signOutUserEverywhere,
} from "@/server/services/admin/users";
import { getAnalyticsCharts } from "@/server/services/analytics/charts";
import { getMarketplaceInventory } from "@/server/services/analytics/inventory";
import { getGrowthSeries, getOpenQueues, getOverviewMetrics, listRecentRegistrations } from "@/server/services/analytics/overview";
import {
  createAnnouncement,
  deleteAnnouncement,
  listAdminAnnouncements,
  setAnnouncementActive,
  updateAnnouncement,
} from "@/server/services/announcements/admin";
import { getWithdrawalPayoutDetails } from "@/server/services/billing/withdrawals";
import {
  createCategory,
  createSkill,
  getAdminTaxonomy,
  moveCategory,
  setCategoryActive,
  setSkillActive,
  updateCategory,
  updateSkill,
} from "@/server/services/taxonomy/admin";
import { actorFromUser, createAdminUser, createUser, createWithdrawal } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { createPasswordUser, signIn } from "../auth/helpers";

setupTestDatabase();

const MISSING_ID = "64b7f0c2a1b2c3d4e5f60799";
const PAGE = { page: 1, pageSize: 20 };

const SETTINGS_VALUES = adminSettingsFormSchema.parse({
  expectedVersion: 1,
  pricing: { monthly: "99", introMonthly: "79", introPeriods: "2", annual: "799" },
  plans: { member: { freelancerProposalsPerMonth: "60", clientOpenJobs: "20" } },
  features: { demoMode: true, showcaseLogins: false, milestonePaymentsMode: "OFF_PLATFORM", withdrawalsEnabled: false, registrationsOpen: true },
  billing: { sellerName: "FORGE", sellerAddress: "", gstin: "", taxRatePercent: "0", pricesIncludeTax: true },
  support: { email: "", phone: "" },
  legal: { reviewed: false },
});

const CATEGORY = { name: "Web development", slug: null, description: "", icon: "code-xml", isActive: true } as const;
const ANNOUNCEMENT = {
  title: "Maintenance",
  body: "Read-only for thirty minutes.",
  audience: "ALL",
  level: "INFO",
  startsAt: "2026-12-14T09:30",
  endsAt: "",
  isActive: true,
} as const;

/** Every admin read and write service, called with plausible input. */
function adminServiceCalls(actor: Actor, targetId: string): Array<[string, () => Promise<unknown>]> {
  return [
    ["listAdminUsers", () => listAdminUsers(actor, parseAdminUserFilters({}), PAGE)],
    ["getAdminUserDetail", () => getAdminUserDetail(actor, targetId)],
    ["changeUserStatus", () => changeUserStatus(actor, { userId: targetId, action: "SUSPEND", reason: "Spam reports" })],
    ["signOutUserEverywhere", () => signOutUserEverywhere(actor, targetId, "Lost phone")],
    ["changeUserRole", () => changeUserRole(actor, { userId: targetId, role: "ADMIN", reason: "Joins the team" })],
    ["listAdminJobs", () => listAdminJobs(actor, parseAdminJobFilters({}), PAGE)],
    ["moderateJob", () => moderateJob(actor, { jobId: MISSING_ID, action: "REMOVE", reason: "Asks for fees" })],
    ["listAdminProposals", () => listAdminProposals(actor, parseAdminProposalFilters({}), PAGE)],
    ["listAdminContracts", () => listAdminContracts(actor, parseAdminContractFilters({}), PAGE)],
    ["getPaymentConfiguration", () => getPaymentConfiguration(actor)],
    ["listAdminTransactions", () => listAdminTransactions(actor, parseAdminTransactionFilters({}), PAGE)],
    ["getAdminTransaction", () => getAdminTransaction(actor, MISSING_ID)],
    ["listAdminWithdrawals", () => listAdminWithdrawals(actor, parseAdminWithdrawalFilters({}), PAGE)],
    ["listWebhookEvents", () => listWebhookEvents(actor, undefined, PAGE)],
    ["listAdminSubscriptions", () => listAdminSubscriptions(actor, parseAdminSubscriptionFilters({}), PAGE)],
    ["getActiveMembersSummary", () => getActiveMembersSummary(actor)],
    ["listAdminDisputes", () => listAdminDisputes(actor, parseAdminDisputeFilters({}), PAGE)],
    ["getAdminDispute", () => getAdminDispute(actor, MISSING_ID)],
    ["listAdminReports", () => listAdminReports(actor, parseAdminReportFilters({}), PAGE)],
    ["countOpenReports", () => countOpenReports(actor)],
    ["handleReport", () => handleReport(actor, { reportId: MISSING_ID, outcome: "DISMISSED", note: "Not a violation" })],
    ["listContactMessages", () => listContactMessages(actor, undefined, PAGE)],
    ["markContactMessageHandled", () => markContactMessageHandled(actor, MISSING_ID)],
    ["moderateReview", () => moderateReview(actor, { reviewId: MISSING_ID, action: "REMOVE", reason: "Abusive language" })],
    ["listAdminUserReviews", () => listAdminUserReviews(actor, targetId)],
    ["listAdminPortfolioProjects", () => listAdminPortfolioProjects(actor, targetId)],
    ["moderatePortfolioProject", () => moderatePortfolioProject(actor, { projectId: MISSING_ID, action: "REMOVE", reason: "Spam link" })],
    ["getAdminSettings", () => getAdminSettings(actor)],
    ["saveAdminSettings", () => saveAdminSettings(actor, SETTINGS_VALUES)],
    ["getAdminTaxonomy", () => getAdminTaxonomy(actor)],
    ["createCategory", () => createCategory(actor, CATEGORY)],
    ["updateCategory", () => updateCategory(actor, { ...CATEGORY, categoryId: MISSING_ID })],
    ["setCategoryActive", () => setCategoryActive(actor, { categoryId: MISSING_ID, isActive: false })],
    ["moveCategory", () => moveCategory(actor, { categoryId: MISSING_ID, direction: "UP" })],
    ["createSkill", () => createSkill(actor, { name: "React", slug: null, categoryId: MISSING_ID, isActive: true })],
    ["updateSkill", () => updateSkill(actor, { name: "React", slug: null, categoryId: MISSING_ID, isActive: true, skillId: MISSING_ID })],
    ["setSkillActive", () => setSkillActive(actor, { skillId: MISSING_ID, isActive: false })],
    ["listAdminAnnouncements", () => listAdminAnnouncements(actor, PAGE)],
    ["createAnnouncement", () => createAnnouncement(actor, ANNOUNCEMENT)],
    ["updateAnnouncement", () => updateAnnouncement(actor, { ...ANNOUNCEMENT, announcementId: MISSING_ID })],
    ["setAnnouncementActive", () => setAnnouncementActive(actor, { announcementId: MISSING_ID, isActive: false })],
    ["deleteAnnouncement", () => deleteAnnouncement(actor, MISSING_ID)],
    ["listAuditLogs", () => listAuditLogs(actor, parseAuditLogFilters({}), PAGE)],
    ["listUserAuditEntries", () => listUserAuditEntries(actor, targetId)],
    ["getOverviewMetrics", () => getOverviewMetrics(actor, "production")],
    ["getGrowthSeries", () => getGrowthSeries(actor, "production", "month")],
    ["listRecentRegistrations", () => listRecentRegistrations(actor, "production", 5)],
    ["getOpenQueues", () => getOpenQueues(actor, "production", 5)],
    ["getAnalyticsCharts", () => getAnalyticsCharts(actor, "demo")],
    ["getMarketplaceInventory", () => getMarketplaceInventory(actor)],
  ];
}

describe("admin services refuse marketplace members", () => {
  it.each(["CLIENT", "FREELANCER"] as const)("refuses a %s on every admin service", async (role) => {
    const member = actorFromUser(await createUser({ role }));
    const target = await createUser({ role: "CLIENT" });
    const calls = adminServiceCalls(member, target._id.toHexString());
    const outcomes: Array<[string, string]> = [];
    for (const [name, call] of calls) {
      const error = await catchError(call());
      outcomes.push([name, error instanceof ForbiddenError ? "forbidden" : String(error)]);
    }
    expect(outcomes.filter(([, outcome]) => outcome !== "forbidden")).toEqual([]);
    expect(outcomes).toHaveLength(50);
  });
});

describe("super-admin-only powers", () => {
  it("refuses role changes, settings edits and payout details to an admin", async () => {
    const admin = actorFromUser(await createAdminUser());
    const target = await createUser({ role: "CLIENT" });
    const withdrawal = await createWithdrawal();

    expect(await catchError(changeUserRole(admin, { userId: target._id.toHexString(), role: "ADMIN", reason: "Joins the team" }))).toBeInstanceOf(
      ForbiddenError,
    );
    expect(await catchError(saveAdminSettings(admin, SETTINGS_VALUES))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(getWithdrawalPayoutDetails(admin, withdrawal._id.toHexString()))).toBeInstanceOf(ForbiddenError);

    const settings = await getAdminSettings(admin);
    expect(settings.canEdit).toBe(false);
    const superAdmin = actorFromUser(await createUser({ role: "SUPER_ADMIN", username: null }));
    expect((await getAdminSettings(superAdmin)).canEdit).toBe(true);
  });

  it("lets an admin manage members but not other staff accounts", async () => {
    const admin = actorFromUser(await createAdminUser());
    const otherAdmin = await createAdminUser();
    const member = await createUser({ role: "FREELANCER" });

    const blocked = await catchError(
      changeUserStatus(admin, { userId: otherAdmin._id.toHexString(), action: "SUSPEND", reason: "Testing access" }),
    );
    expect(blocked).toBeInstanceOf(ForbiddenError);
    expect(await catchError(signOutUserEverywhere(admin, otherAdmin._id.toHexString(), "Testing access"))).toBeInstanceOf(ForbiddenError);

    const result = await changeUserStatus(admin, { userId: member._id.toHexString(), action: "SUSPEND", reason: "Spam reports" });
    expect(result.status).toBe("SUSPENDED");
  });

  it("refuses the super-admin-only actions to a signed-in admin", async () => {
    const admin = await createPasswordUser({ role: "ADMIN" });
    const target = await createUser({ role: "CLIENT" });
    const withdrawal = await createWithdrawal();
    await signIn(admin.email);

    const results = await Promise.all([
      changeUserRoleAction({ userId: target._id.toHexString(), role: "ADMIN", reason: "Joins the team" }),
      grantMembershipAction({ userId: target._id.toHexString(), months: 2, reason: "Partner pilot" }),
      viewPayoutDetailsAction({ withdrawalId: withdrawal._id.toHexString() }),
      updatePlatformSettingsAction({
        expectedVersion: 1,
        pricing: { monthly: "99", introMonthly: "79", introPeriods: "2", annual: "799" },
        plans: { member: { freelancerProposalsPerMonth: "60", clientOpenJobs: "20" } },
        features: {
          demoMode: true,
          showcaseLogins: false,
          milestonePaymentsMode: "OFF_PLATFORM",
          withdrawalsEnabled: false,
          registrationsOpen: true,
        },
        billing: { sellerName: "FORGE", sellerAddress: "", gstin: "", taxRatePercent: "0", pricesIncludeTax: true },
        support: { email: "", phone: "" },
        legal: { reviewed: false },
      }),
    ]);
    expect(results.map((result) => (result.ok ? "ok" : result.error.code))).toEqual(["FORBIDDEN", "FORBIDDEN", "FORBIDDEN", "FORBIDDEN"]);
  });
});
