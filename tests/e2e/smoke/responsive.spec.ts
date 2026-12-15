// What: responsive layout of FORGE's key pages per role (public pages signed out, a paid freelancer, a paid client, a super admin) at 360, 768 and 1440 px: nothing scrolls or sticks out sideways, the navigation opens on phones (the public menu sheet, the app's sidebar sheet) and is in place on wider screens, empty states render for new accounts, the loading skeleton (loading.tsx) shows while a page's server answer is on its way, and missing pages and records show the not-found state with a way back.
// Inputs: new accounts made through the UI (paid memberships through the Razorpay simulator; the super admin promoted by the bootstrapped one), forge_e2e.
// Outputs: Playwright results tagged @smoke and @responsive; overflow problems are soft assertions that name the page, the width and the offending elements.
import type { Page } from "@playwright/test";
import { ObjectId } from "mongodb";
import { expect, test } from "../support/fixtures";
import { createStaffAccount } from "../support/flows/admin";
import { createMember } from "../support/flows/member";
import { mainHeading } from "../support/flows/ui";
import { expectLoadingSkeleton, expectNoHorizontalOverflow, VIEWPORTS } from "../support/layout";

interface KeyPage {
  path: string;
  /** An empty state this page shows for a new account (EmptyState title). */
  empty?: string;
}

const PUBLIC_PAGES: readonly KeyPage[] = [
  { path: "/" },
  { path: "/explore" },
  { path: "/categories" },
  { path: "/pricing" },
  { path: "/about" },
  { path: "/contact" },
  { path: "/terms" },
  { path: "/login" },
  { path: "/register" },
  { path: "/forgot-password" },
];

const FREELANCER_PAGES: readonly KeyPage[] = [
  { path: "/dashboard" },
  { path: "/dashboard/jobs" },
  { path: "/dashboard/saved-jobs", empty: "No saved jobs yet" },
  { path: "/dashboard/invitations", empty: "No pending invitations" },
  { path: "/dashboard/applications", empty: "No proposals yet" },
  { path: "/dashboard/projects", empty: "No active projects" },
  { path: "/dashboard/earnings" },
  { path: "/dashboard/messages", empty: "No conversations yet" },
  { path: "/dashboard/profile" },
  { path: "/dashboard/portfolio" },
  { path: "/dashboard/subscription" },
  { path: "/dashboard/settings" },
];

const CLIENT_PAGES: readonly KeyPage[] = [
  { path: "/client/dashboard" },
  { path: "/client/jobs", empty: "No open jobs" },
  { path: "/client/jobs?tab=drafts", empty: "No drafts" },
  { path: "/client/jobs/create" },
  { path: "/client/applications", empty: "No applicants yet" },
  { path: "/client/contracts", empty: "No active contracts" },
  { path: "/client/payments" },
  { path: "/client/messages", empty: "No conversations yet" },
  { path: "/client/settings" },
];

function adminPages(ownUserId: string, nothingMatches: string): KeyPage[] {
  return [
    { path: "/admin" },
    { path: "/admin/analytics" },
    { path: "/admin/users" },
    { path: `/admin/users?q=${nothingMatches}`, empty: "No users match these filters" },
    { path: `/admin/users/${ownUserId}` },
    { path: "/admin/jobs" },
    { path: "/admin/contracts" },
    { path: "/admin/disputes" },
    { path: "/admin/reports" },
    { path: "/admin/payments" },
    { path: "/admin/subscriptions" },
    { path: "/admin/demo-data" },
    { path: "/admin/audit-logs" },
    { path: "/admin/settings" },
  ];
}

/** Every page at every width: its heading shows, its empty state (if any) renders, nothing overflows sideways. */
async function checkPagesAtEveryWidth(page: Page, pages: readonly KeyPage[]): Promise<void> {
  for (const viewport of VIEWPORTS) {
    await test.step(`key pages at ${viewport.name}`, async () => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const key of pages) {
        await page.goto(key.path);
        await expect(mainHeading(page), `${key.path} shows its heading`).toBeVisible();
        if (key.empty) await expect(page.getByRole("main").getByText(key.empty, { exact: true }), `${key.path}: empty state`).toBeVisible();
        await expectNoHorizontalOverflow(page, key.path);
      }
    });
  }
}

/**
 * Not-found state (src/app/not-found.tsx): an unknown address, a record that
 * does not exist and a malformed id all show "We could not find that page"
 * (never an error screen or a 5xx, which page health would fail) with the
 * way back for this viewer, and the screen fits a phone.
 */
async function checkNotFound(page: Page, paths: readonly string[], wayBack: string): Promise<void> {
  await test.step("missing pages and records show the not-found state with a way back", async () => {
    await page.setViewportSize({ width: 360, height: 740 });
    for (const path of paths) {
      await page.goto(path);
      await expect(mainHeading(page), `${path}: the not-found state`).toHaveText("We could not find that page");
      await expect(page.getByRole("main").getByRole("link", { name: wayBack, exact: true }), `${path}: ${wayBack}`).toBeVisible();
      await expectNoHorizontalOverflow(page, `${path} (not found)`);
    }
  });
}

/** A valid id that no record has (ids are unique, so a new one names nothing). */
function missingId(): string {
  return new ObjectId().toHexString();
}

/**
 * The app shell's navigation: below 768 px the sidebar is a sheet behind
 * "Toggle navigation" that opens, leads to `link` and closes; from 768 px the
 * sidebar shows the link directly.
 */
async function checkAppNavigation(page: Page, start: string, link: string, path: string): Promise<void> {
  await test.step("the navigation opens on a phone and leads to a page", async () => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(start);
    const sheet = page.getByRole("dialog", { name: "Navigation" });
    await expect(sheet).toBeHidden();
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("link", { name: link, exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page, `${start} with the navigation open`);
    await sheet.getByRole("link", { name: link, exact: true }).click();
    await expect(sheet).toBeHidden();
    await page.waitForURL((url) => url.pathname === path);
    await expect(mainHeading(page)).toBeVisible();
  });
  await test.step("the sidebar is in place from 768 px", async () => {
    for (const width of [768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(start);
      await expect(page.getByRole("link", { name: link, exact: true }).first()).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Navigation" })).toBeHidden();
    }
  });
}

test.describe("responsive layout", { tag: ["@smoke", "@responsive"] }, () => {
  test("public pages fit 360, 768 and 1440 px, the menu opens on a phone and missing pages show the not-found state", async ({ page }) => {
    test.setTimeout(5 * 60_000);
    await checkPagesAtEveryWidth(page, PUBLIC_PAGES);

    await test.step("the menu opens on a phone and leads to a page", async () => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto("/");
      const header = page.getByRole("banner");
      await expect(header.getByRole("navigation", { name: "Main" })).toBeHidden();
      await header.getByRole("button", { name: "Open menu" }).click();
      const menu = page.getByRole("dialog").filter({ has: page.getByRole("navigation", { name: "Main" }) });
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("link", { name: "Sign in" })).toBeVisible();
      await expectNoHorizontalOverflow(page, "/ with the menu open");
      await menu.getByRole("link", { name: "Pricing", exact: true }).click();
      await page.waitForURL((url) => url.pathname === "/pricing");
      await expect(menu).toBeHidden();
      await expect(mainHeading(page)).toBeVisible();
    });

    await test.step("the header links show from 768 px", async () => {
      for (const width of [768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/");
        const header = page.getByRole("banner");
        await expect(header.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Pricing", exact: true })).toBeVisible();
        await expect(header.getByRole("button", { name: "Open menu" })).toBeHidden();
      }
    });

    await checkNotFound(page, ["/no-such-page", "/about/no-such-section"], "Go to the home page");
  });

  test("a paid freelancer's pages fit every width, with navigation, empty, loading and not-found states", async ({ page, db, newAccount }) => {
    test.setTimeout(8 * 60_000);
    await test.step("a new freelancer pays for a membership", async () => {
      await createMember(page, db, newAccount("FREELANCER"));
    });
    await checkPagesAtEveryWidth(page, FREELANCER_PAGES);
    await checkAppNavigation(page, "/dashboard", "Saved jobs", "/dashboard/saved-jobs");
    await test.step("the loading skeleton shows while a page loads", async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await expectLoadingSkeleton(page, {
        from: "/dashboard",
        link: (current) => current.getByRole("link", { name: "Saved jobs", exact: true }).first(),
        to: "/dashboard/saved-jobs",
        heading: "Saved jobs",
      });
      await expect(page.getByRole("main").getByText("No saved jobs yet", { exact: true })).toBeVisible();
    });
    await checkNotFound(
      page,
      [
        `/dashboard/projects/${missingId()}`,
        "/dashboard/projects/not-an-id",
        `/dashboard/applications/${missingId()}`,
        "/jobs/no-such-job",
        "/freelancers/no-such-freelancer",
      ],
      "Go to dashboard",
    );
  });

  test("a paid client's pages fit every width, with navigation, empty, loading and not-found states", async ({ page, db, newAccount }) => {
    test.setTimeout(8 * 60_000);
    await test.step("a new client pays for a membership", async () => {
      await createMember(page, db, newAccount("CLIENT"));
    });
    await checkPagesAtEveryWidth(page, CLIENT_PAGES);
    await checkAppNavigation(page, "/client/dashboard", "Contracts", "/client/contracts");
    await test.step("the loading skeleton shows while a page loads", async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await expectLoadingSkeleton(page, {
        from: "/client/dashboard",
        link: (current) => current.getByRole("link", { name: "Contracts", exact: true }).first(),
        to: "/client/contracts",
        heading: "Contracts",
        // src/app/client/contracts/loading.tsx: the contract list's own skeleton.
        skeleton: "Loading your contracts",
      });
      await expect(page.getByRole("main").getByText("No active contracts", { exact: true })).toBeVisible();
    });
    await checkNotFound(page, [`/client/contracts/${missingId()}`, "/client/contracts/not-an-id", `/client/jobs/${missingId()}`, `/client/jobs/${missingId()}/edit`], "Go to dashboard");
  });

  test("the super admin console fits every width, with navigation, an empty state, loading and not-found states", async ({
    page,
    browser,
    db,
    newAccount,
    pageHealthMonitor,
  }, testInfo) => {
    test.setTimeout(8 * 60_000);
    const staff = await test.step("a new super admin", () =>
      createStaffAccount(page, db, newAccount("SUPER_ADMIN"), "SUPER_ADMIN", { browser, testInfo, monitor: pageHealthMonitor }),
    );
    const nothingMatches = `no-such-user-${Date.now().toString(36)}`;
    await checkPagesAtEveryWidth(page, adminPages(staff.userId, nothingMatches));
    await checkAppNavigation(page, "/admin", "Users", "/admin/users");
    await test.step("the loading skeleton shows while a page loads", async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await expectLoadingSkeleton(page, {
        from: "/admin",
        link: (current) => current.getByRole("link", { name: "Users", exact: true }).first(),
        to: "/admin/users",
        heading: "Users",
      });
    });
    await checkNotFound(page, [`/admin/users/${missingId()}`, "/admin/users/not-an-id", `/admin/disputes/${missingId()}`, "/admin/no-such-area"], "Go to dashboard");
  });
});
