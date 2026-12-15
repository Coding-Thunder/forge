// What: the membership lifecycle behind the Payment Shield: the maintenance cron (fixture CRON_SECRET) expires memberships whose period ended and access stops; a cancelled membership keeps full access until the end of the paid period (and can be resumed), then loses it.
// Inputs: paying members created through the UI, forge_e2e (period end moved into the past), the cron endpoint called with the request fixture.
// Outputs: Playwright results tagged @payment-shield.
import type { APIRequestContext, Page } from "@playwright/test";
import { E2E_CRON_SECRET } from "../support/constants";
import type { E2EDatabase } from "../support/db";
import { expect, test } from "../support/fixtures";
import { createMember } from "../support/flows/member";
import type { MemberRole } from "../support/flows/onboarding";
import { billingPath, cancelMembership, runMaintenanceCron } from "../support/flows/shield";
import { definitionFor, mainHeading } from "../support/flows/ui";

const ROLES: readonly MemberRole[] = ["FREELANCER", "CLIENT"];

function homePath(role: MemberRole): string {
  return role === "FREELANCER" ? "/dashboard" : "/client/dashboard";
}

/** Member-only page and route handler both open. */
async function expectAccess(page: Page, role: MemberRole): Promise<void> {
  const home = homePath(role);
  await page.goto(home);
  await expect(page).toHaveURL((url) => url.pathname === home);
  await page.goto("/jobs");
  await expect(page).toHaveURL((url) => url.pathname === "/jobs");
  await expect(mainHeading(page)).toHaveText("Jobs");
  expect((await page.request.get("/api/conversations")).status()).toBe(200);
}

/** Member-only page goes to /membership?next=, the route handler answers 402. */
async function expectLocked(page: Page, role: MemberRole): Promise<void> {
  for (const path of [homePath(role), "/jobs"]) {
    await page.goto(path);
    await expect(page).toHaveURL((url) => url.pathname === "/membership" && url.searchParams.get("next") === path);
  }
  const response = await page.request.get("/api/conversations");
  expect(response.status()).toBe(402);
  expect(((await response.json()) as { error?: { code?: string } }).error?.code).toBe("MEMBERSHIP_REQUIRED");
}

/**
 * Moves the period end into the past while the browser is idle (so no request applies expiry lazily), then runs the cron.
 * The cron expires every membership whose period ended, so both steps hold the "maintenance-cron" lock: another
 * worker's cron run cannot expire this membership between the two steps.
 */
async function endPeriodAndRunCron(page: Page, request: APIRequestContext, db: E2EDatabase, userId: string): Promise<Record<string, unknown>> {
  await page.goto("about:blank");
  return db.withLock("maintenance-cron", "exclusive", async () => {
    await db.setSubscriptionPeriodEnd(userId, new Date(Date.now() - 60_000));
    expect((await db.currentSubscription(userId))?.status, "still ACTIVE in the database until the cron runs").toBe("ACTIVE");
    return runMaintenanceCron(request);
  });
}

test.describe("Payment Shield: membership lifecycle", { tag: "@payment-shield" }, () => {
  test("the maintenance cron refuses requests without the secret", async ({ request }) => {
    expect((await request.post("/api/cron/maintenance")).status()).toBe(401);
    expect((await request.get("/api/cron/maintenance", { headers: { Authorization: "Bearer not-the-secret" } })).status()).toBe(401);
    expect((await request.get("/api/cron/maintenance", { headers: { Authorization: E2E_CRON_SECRET } })).status(), "the Bearer scheme is required").toBe(401);
  });

  for (const role of ROLES) {
    test(`${role.toLowerCase()}: the maintenance cron expires a membership whose period ended, and access stops`, async ({ page, request, db, newAccount }) => {
      const { userId } = await createMember(page, db, newAccount(role));
      await test.step("a member opens member-only pages", () => expectAccess(page, role));

      await test.step("the period ends; the cron expires the membership", async () => {
        const report = await endPeriodAndRunCron(page, request, db, userId);
        expect(report.ok).toBe(true);
        expect(report.expiredMemberships, "the cron expired at least this membership").toEqual(expect.any(Number));
        expect(Number(report.expiredMemberships)).toBeGreaterThanOrEqual(1);
        expect((await db.currentSubscription(userId))?.status).toBe("EXPIRED");
      });

      await test.step("member-only pages lead to /membership and route handlers answer 402", () => expectLocked(page, role));

      await test.step("the billing page says the membership ended and offers renewal", async () => {
        await page.goto(billingPath(role));
        const summary = page.getByRole("region", { name: "Your membership" });
        await expect(definitionFor(summary, "Status")).toHaveText("Expired");
        await expect(summary.getByRole("link", { name: "Renew membership" })).toBeVisible();
        await expect(summary.getByText("Your profile and settings stay open. Renew to use the marketplace again.")).toBeVisible();
      });
    });

    test(`${role.toLowerCase()}: a cancelled membership keeps access until the period end, then loses it`, async ({ page, request, db, newAccount }) => {
      const { userId } = await createMember(page, db, newAccount(role));

      await test.step("cancel, resume, and cancel again from the billing page", async () => {
        await cancelMembership(page, role);
        expect((await db.currentSubscription(userId))?.cancelAtPeriodEnd).toBe(true);
        await page.getByRole("button", { name: "Keep my membership" }).click();
        await expect(page.getByRole("button", { name: "Cancel membership" })).toBeVisible();
        await expect.poll(async () => (await db.currentSubscription(userId))?.cancelAtPeriodEnd).toBe(false);
        await cancelMembership(page, role);
        const summary = page.getByRole("region", { name: "Your membership" });
        await expect(definitionFor(summary, "Renewal")).toHaveText("Cancelled, no reminders");
        await expect(definitionFor(summary, "Access until")).toBeVisible();
      });

      await test.step("until the period ends, everything stays open", async () => {
        const subscription = await db.currentSubscription(userId);
        expect(subscription?.status).toBe("ACTIVE");
        expect(subscription?.cancelAtPeriodEnd).toBe(true);
        await expectAccess(page, role);
      });

      await test.step("the period ends: the cron expires it and access stops", async () => {
        await endPeriodAndRunCron(page, request, db, userId);
        expect((await db.currentSubscription(userId))?.status).toBe("EXPIRED");
        await expectLocked(page, role);
      });
    });
  }
});
