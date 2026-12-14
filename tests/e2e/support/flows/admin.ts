// What: admin console flows through the real UI: the bootstrapped super admin's saved session, staff accounts made the way FORGE makes them (a registered account promoted with "Change role"), finding and inspecting users, suspending and reactivating them, moderating jobs, support view, the audit log and the platform settings form.
// Inputs: Playwright pages (staff pages signed in as ADMIN or SUPER_ADMIN), the forge_e2e helper, TestAccounts from the `newAccount` fixture, reasons and setting values.
// Outputs: the browser on the expected admin page after each step, with the change checked on the page; user ids from forge_e2e where a spec needs them.
import path from "node:path";
import { expect, type Browser, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { TestAccount } from "../accounts";
import type { E2EDatabase } from "../db";
import type { PageHealthMonitor } from "../page-health";
import { closeParties, openParty, type Party } from "../parties";
import { findProjectRoot } from "../project";
import { waitFor } from "../wait";
import { register, signIn, signOut, verifyEmailViaOutbox } from "./auth";
import { confirmDialog, dataRow, exact, mainHeading, selectOption, toast, usesCardLayout } from "./ui";

/** The bootstrapped super admin's session, saved once per run by tests/e2e/staff.setup.ts (the app allows 8 sign-ins per email per 15 minutes). */
export const SUPER_ADMIN_STATE = path.join(findProjectRoot(__dirname), ".auth", "super-admin.json");

export type StaffRole = "ADMIN" | "SUPER_ADMIN";
export type AnyRole = StaffRole | "CLIENT" | "FREELANCER";

/** ROLE_LABELS (src/lib/domain/enums.ts). */
export const ROLE_LABEL: Record<AnyRole, string> = {
  SUPER_ADMIN: "Super admin",
  ADMIN: "Admin",
  CLIENT: "Client",
  FREELANCER: "Freelancer",
};

export const adminUi = {
  /** A titled Section of an admin page (a region named by its heading). */
  section: (page: Page, title: string) => page.getByRole("region", { name: title, exact: true }),
  /** The list search of an admin page (the top bar has a "Search users" box too, so it is scoped to the main content). */
  listSearch: (page: Page, label: string) => page.getByRole("main").getByRole("searchbox", { name: label }),
  supportBanner: (page: Page) => page.getByRole("region", { name: "Support view", exact: true }),
  /** The app shell's navigation: the sidebar, a sheet named "Navigation" below 768 px. */
  navToggle: (page: Page) => page.getByRole("button", { name: "Toggle navigation" }),
  /** An audit log entry (a list item whose action, in code, is exactly `action`, for example "user.suspended"). */
  auditEntry: (page: Page, action: string) =>
    page.getByRole("main").getByRole("listitem").filter({ has: page.locator("code", { hasText: exact(action) }) }),
} as const;

/**
 * Opens an area of the console from its navigation: the sidebar on wide
 * screens, the "Navigation" sheet (behind "Toggle navigation") below 768 px.
 * Waits for the area's page heading (`heading`, default the link text).
 */
export async function openAdminArea(page: Page, link: string, heading: string = link): Promise<void> {
  if (usesCardLayout(page)) {
    await adminUi.navToggle(page).click();
    const sheet = page.getByRole("dialog", { name: "Navigation" });
    await expect(sheet).toBeVisible();
    await sheet.getByRole("link", { name: link, exact: true }).click();
    await expect(sheet).toBeHidden();
  } else {
    // The sidebar comes first in the document, before any same-named link in the page (breadcrumbs, cards).
    await page.getByRole("link", { name: link, exact: true }).first().click();
  }
  await expect(mainHeading(page)).toHaveText(heading);
}

/** Types into a list's search box (FilterBar) and waits until the URL carries the query. */
export async function searchList(page: Page, label: string, query: string): Promise<void> {
  const box = adminUi.listSearch(page, label);
  await box.fill(query);
  await box.press("Enter");
  await page.waitForURL((url) => url.searchParams.get("q") === query);
}

/** Picks an option of a FilterBar select and waits until the URL carries `param=value` (`null`: the parameter is gone). */
export async function filterList(page: Page, label: string, option: string, param: string, value: string | null): Promise<void> {
  await selectOption(page.getByRole("main"), label, option);
  await page.waitForURL((url) => url.searchParams.get(param) === value);
}

/**
 * The DataTable row (or card) with `text`, following the list's "Next"
 * links until it shows: lists ordered by recent activity move while other
 * specs run in parallel.
 */
export async function findRowOnPages(page: Page, caption: string, text: string | RegExp, maxPages = 5): Promise<Locator> {
  for (let visited = 1; ; visited += 1) {
    await expect(page.getByRole(usesCardLayout(page) ? "list" : "table", { name: caption, exact: true })).toBeVisible();
    const row = dataRow(page, caption, text);
    if ((await row.count()) > 0) return row;
    const next = page.getByRole("navigation", { name: "Pagination" }).getByRole("link", { name: "Next" });
    if (visited >= maxPages || (await next.count()) === 0) {
      throw new Error(`findRowOnPages: no row with ${String(text)} in "${caption}" on ${visited} page(s)`);
    }
    const current = new URL(page.url()).searchParams.get("page") ?? "1";
    await next.click();
    await page.waitForURL((url) => (url.searchParams.get("page") ?? "1") !== current);
  }
}

/** The bootstrapped super admin in a browser context of its own (its saved session; it is never signed out). */
export function openBootstrapAdmin(browser: Browser, testInfo: TestInfo, monitor: PageHealthMonitor): Promise<Party> {
  return openParty(browser, testInfo, monitor, { storageState: SUPER_ADMIN_STATE });
}

/** Opens /admin/users/<id> for the account with `email`; returns its id. */
export async function openAdminUser(page: Page, db: E2EDatabase, email: string): Promise<string> {
  const user = await db.findUserByEmail(email);
  if (!user) throw new Error(`openAdminUser: no user ${email}`);
  const userId = user._id.toHexString();
  await page.goto(`/admin/users/${userId}`);
  await expect(mainHeading(page)).toContainText(user.fullName);
  return userId;
}

/** On /admin/users/<id> (super admins only): "Change role", pick the role, give the reason; waits until the Role section shows it. */
export async function changeRole(page: Page, role: AnyRole, reason: string): Promise<void> {
  await adminUi.section(page, "Role").getByRole("button", { name: "Change role" }).click();
  const dialog = page.getByRole("dialog", { name: "Change role" });
  await expect(dialog).toBeVisible();
  await selectOption(dialog, "Role", ROLE_LABEL[role]);
  await dialog.getByRole("textbox", { name: "Reason" }).fill(reason);
  await dialog.getByRole("button", { name: "Change role", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Role changed.")).toBeVisible();
  await expect(adminUi.section(page, "Role").getByText(ROLE_LABEL[role], { exact: true })).toBeVisible();
}

export interface StaffAccount {
  account: TestAccount;
  userId: string;
}

/**
 * A staff account made the way FORGE makes one: the person registers and
 * verifies their email (`page`, their own browser), the bootstrapped super
 * admin promotes them with "Change role" (in a context of its own), then the
 * person signs out and signs in again through /login, which opens /admin.
 */
export async function createStaffAccount(
  page: Page,
  db: E2EDatabase,
  account: TestAccount,
  role: StaffRole,
  people: { browser: Browser; testInfo: TestInfo; monitor: PageHealthMonitor },
): Promise<StaffAccount> {
  await register(page, account);
  await verifyEmailViaOutbox(page, db, account.email);
  const admin = await openBootstrapAdmin(people.browser, people.testInfo, people.monitor);
  try {
    await openAdminUser(admin.page, db, account.email);
    await changeRole(admin.page, role, `E2E: ${ROLE_LABEL[role].toLowerCase()} access for the ${people.testInfo.project.name} run`);
  } finally {
    await closeParties([admin]);
  }
  await expect.poll(async () => (await db.findUserByEmail(account.email))?.role ?? null, { message: `role of ${account.email}` }).toBe(role);
  // The fresh session from sign-up is still valid; staff land on /admin (the wizard is for members only).
  await page.goto("/onboarding");
  await page.waitForURL(/\/admin(\?|$)/);
  await signOut(page);
  await signIn(page, account);
  await page.waitForURL(/\/admin(\?|$)/);
  await expect(mainHeading(page)).toHaveText("Overview");
  return { account, userId: await db.userIdByEmail(account.email) };
}

/** Clicks `trigger`, writes `reason` in the ReasonDialog titled `title` and confirms with `confirmLabel`. */
export async function confirmWithReason(page: Page, trigger: Locator, title: string, confirmLabel: string, reason: string, reasonLabel = "Reason"): Promise<void> {
  await trigger.click();
  await confirmDialog(page, title, confirmLabel, async (dialog) => {
    await dialog.getByRole("textbox", { name: reasonLabel }).fill(reason);
  });
}

/** On /admin/users/<id>: suspend with a reason; waits for the "Suspended" status and the reason. */
export async function suspendUser(page: Page, fullName: string, reason: string): Promise<void> {
  const status = adminUi.section(page, "Account status");
  await confirmWithReason(page, status.getByRole("button", { name: "Suspend", exact: true }), `Suspend ${fullName}?`, "Suspend account", reason);
  await expect(toast(page, /Account suspended/)).toBeVisible();
  await expect(status.getByText("Suspended", { exact: true })).toBeVisible();
  await expect(status.getByText(reason, { exact: true })).toBeVisible();
}

/** On /admin/users/<id>: reactivate with a reason; waits for the "Active" status. */
export async function reactivateUser(page: Page, fullName: string, reason: string): Promise<void> {
  const status = adminUi.section(page, "Account status");
  await confirmWithReason(page, status.getByRole("button", { name: "Reactivate", exact: true }), `Reactivate ${fullName}?`, "Reactivate account", reason);
  await expect(toast(page, "Account reactivated.")).toBeVisible();
  await expect(status.getByText("Active", { exact: true })).toBeVisible();
  await expect(status.getByRole("button", { name: "Suspend", exact: true })).toBeVisible();
}

/** On /admin/users/<id>: "Start support view" with a reason; ends on the member's home with the support banner. */
export async function startSupportView(page: Page, fullName: string, reason: string): Promise<Locator> {
  await confirmWithReason(
    page,
    page.getByRole("main").getByRole("button", { name: "Start support view" }),
    `See FORGE as ${fullName}`,
    "Start support view",
    reason,
    "Why do you need to see their account?",
  );
  await page.waitForURL(/\/(dashboard|client\/dashboard)(\?|$)/);
  const banner = adminUi.supportBanner(page);
  await expect(banner).toContainText(`you are seeing FORGE as ${fullName}`);
  await expect(banner).toContainText(`Reason: ${reason}`);
  return banner;
}

/** "End support view" in the banner: back on /admin/users/<id> without the banner. */
export async function endSupportView(page: Page, targetUserId: string): Promise<void> {
  await adminUi.supportBanner(page).getByRole("button", { name: "End support view" }).click();
  await page.waitForURL(new RegExp(`/admin/users/${targetUserId}(\\?|$)`));
  await expect(adminUi.supportBanner(page)).toHaveCount(0);
}

export type JobModeration = "Flag" | "Remove" | "Restore" | "Clear flag";

const MODERATION_DIALOGS: Record<JobModeration, { title: string; confirm: string }> = {
  Flag: { title: "Flag this job for review?", confirm: "Flag job" },
  Remove: { title: "Remove this job?", confirm: "Remove job" },
  Restore: { title: "Restore this job?", confirm: "Restore job" },
  "Clear flag": { title: "Clear the flag?", confirm: "Clear flag" },
};

/** On /admin/jobs: the row (or card) of a job, by its title. */
export function adminJobRow(page: Page, title: string): Locator {
  return dataRow(page, "Jobs", title);
}

/** On /admin/jobs (filtered to the job): a moderation action with its reason; waits for the new moderation state in the row. */
export async function moderateJob(page: Page, title: string, action: JobModeration, reason: string, expected: "OK" | "Flagged" | "Removed"): Promise<void> {
  const row = adminJobRow(page, title);
  const dialog = MODERATION_DIALOGS[action];
  await confirmWithReason(page, row.getByRole("button", { name: action, exact: true }), dialog.title, dialog.confirm, reason);
  await expect(row.getByText(expected, { exact: true })).toBeVisible();
}

/** /admin/audit-logs filtered through its form (actor, action prefix, target user); waits for the filtered URL. */
export async function filterAuditLog(page: Page, filters: { actor?: string; action?: string; target?: string }): Promise<void> {
  await page.goto("/admin/audit-logs");
  await expect(mainHeading(page)).toHaveText("Audit log");
  const form = page.getByRole("search", { name: "Filter audit log" });
  if (filters.actor !== undefined) await form.getByLabel("Actor", { exact: true }).fill(filters.actor);
  if (filters.action !== undefined) await form.getByLabel("Action starts with").fill(filters.action);
  if (filters.target !== undefined) await form.getByLabel("Target user").fill(filters.target);
  await form.getByRole("button", { name: "Apply" }).click();
  await page.waitForURL((url) =>
    (filters.actor === undefined || url.searchParams.get("actor") === filters.actor) &&
    (filters.action === undefined || url.searchParams.get("action") === filters.action) &&
    (filters.target === undefined || url.searchParams.get("target") === filters.target),
  );
}

/**
 * The form input the settings page sends to `updatePlatformSettingsAction`
 * (src/components/admin/settings-form.tsx `defaultsFrom`): rupee text for
 * prices, text for counts, the version the editor loaded.
 */
export function settingsFormInput(settings: Record<string, unknown>): Record<string, unknown> {
  const object = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});
  const rupees = (minor: unknown) => {
    const value = Number(minor) / 100;
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  };
  const pricing = object(settings.pricing);
  const member = object(object(settings.plans).member);
  const billing = object(settings.billing);
  const support = object(settings.support);
  return {
    expectedVersion: Number(settings.version),
    pricing: {
      monthly: rupees(pricing.monthly),
      introMonthly: rupees(pricing.introMonthly),
      introPeriods: String(pricing.introPeriods),
      annual: rupees(pricing.annual),
    },
    plans: { member: { freelancerProposalsPerMonth: String(member.freelancerProposalsPerMonth), clientOpenJobs: String(member.clientOpenJobs) } },
    features: { ...object(settings.features) },
    billing: {
      sellerName: String(billing.sellerName ?? ""),
      sellerAddress: String(billing.sellerAddress ?? ""),
      gstin: String(billing.gstin ?? ""),
      taxRatePercent: String(billing.taxRatePercent ?? 0),
      pricesIncludeTax: Boolean(billing.pricesIncludeTax),
    },
    support: { email: String(support.email ?? ""), phone: String(support.phone ?? "") },
    legal: { reviewed: Boolean(object(settings.legal).reviewed) },
  };
}

/** On /admin/settings (super admins): saves the form and waits for the confirmation; returns the new version from forge_e2e. */
export async function saveSettings(page: Page, db: E2EDatabase): Promise<number> {
  const before = Number((await db.platformSettings())?.version);
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(toast(page, "Settings saved.")).toBeVisible();
  return waitFor(
    async () => {
      const version = Number((await db.platformSettings())?.version);
      return version > before ? version : null;
    },
    { message: "the settings version to increase" },
  );
}
