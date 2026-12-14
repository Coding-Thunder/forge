// What: sample (showcase) account sign-in end to end against forge_e2e: the harness seeds a demo batch large enough for every showcase scenario (scripts/demo.ts, no password override, so the seed derives the sample password from the fixture BETTER_AUTH_SECRET exactly like the server), the bootstrapped super admin turns "Showcase sign-ins" on, a visitor opens the sample freelancer account from the /login panel and sees a populated dashboard, then the admin turns sample sign-in off and the visitor's very next page and next server action are refused as signed out (well within the 300-second cookie cache).
// Inputs: the bootstrapped super admin's saved session, a fresh visitor browser context, forge_e2e; the "demo-data" lock (one demo writer at a time) and the "platform-settings" lock (sample sign-in is switched on and off).
// Outputs: Playwright results tagged @smoke and @showcase.
import type { Page } from "@playwright/test";
import { E2E_SHOWCASE_EMAILS } from "../support/constants";
import { toObjectId } from "../support/db";
import { e2eProcessEnv } from "../support/env";
import { expect, test } from "../support/fixtures";
import { openBootstrapAdmin, saveSettings } from "../support/flows/admin";
import { expectStatCard, mainHeading } from "../support/flows/ui";
import { closeParties, openParty, type Party } from "../support/parties";
import { findProjectRoot, runTsxScript } from "../support/project";
import { callServerAction, expectActionRefused } from "../support/server-actions";

/** The quantities the seed needs for every showcase scenario (tests/unit/demo/world.test.ts checks the same size). */
const SEED_ARGS = [
  "seed",
  "--freelancers", "16",
  "--clients", "4",
  "--jobs", "24",
  "--proposals", "80",
  "--contracts", "20",
  "--reviews", "10",
  "--messages", "120",
  "--portfolio-projects", "16",
  "--notifications", "60",
  "--seed", "4343",
];

/** Marks every notification read: any signed-in member may call it, so a refusal can only mean "signed out". */
const MARK_ALL_READ = { file: "src/server/actions/notifications.ts", name: "markAllNotificationsReadAction", path: "/dashboard/notifications", input: {} };

/** The cookie cache lifetime (src/server/auth/auth.ts): revocation must not wait for it. */
const COOKIE_CACHE_MS = 300_000;

function totalOf(counts: Record<string, number>): number {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

async function setShowcaseSignIns(page: Page, db: Parameters<typeof saveSettings>[1], on: boolean): Promise<void> {
  await page.goto("/admin/settings");
  await expect(mainHeading(page)).toHaveText("Platform settings");
  const toggle = page.getByRole("switch", { name: "Showcase sign-ins" });
  if ((await toggle.getAttribute("aria-checked")) !== String(on)) {
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", String(on));
    await saveSettings(page, db);
  }
}

test.describe("sample account sign-in", { tag: ["@smoke", "@showcase"] }, () => {
  test("a visitor opens the sample freelancer account from /login, and is signed out on the next request once a super admin turns sample sign-in off", async ({
    browser,
    db,
    pageHealthMonitor,
  }, testInfo) => {
    test.setTimeout(600_000);
    const root = findProjectRoot(__dirname);
    // No DEMO_SHOWCASE_PASSWORD: the seed derives the sample password from the fixture BETTER_AUTH_SECRET, as the app server does.
    const scriptEnv = e2eProcessEnv(process.env);
    let admin: Party | null = null;
    let visitor: Party | null = null;
    let showcaseOn = false;

    await db.withLock(
      "demo-data",
      "exclusive",
      async () => {
        try {
          expect(totalOf(await db.demoRecordCounts()), "no demo data before the test").toBe(0);
          await test.step("seed: a demo batch with every showcase scenario (scripts/demo.ts against forge_e2e)", async () => {
            const result = await runTsxScript({ root, script: "scripts/demo.ts", args: SEED_ARGS, env: scriptEnv, label: "demo-seed", timeoutMs: 180_000 });
            expect(result.output).toContain(`Showcase accounts: ${E2E_SHOWCASE_EMAILS.FREELANCER}, ${E2E_SHOWCASE_EMAILS.CLIENT}`);
          });

          await db.withLock("platform-settings", "exclusive", async () => {
            admin = await openBootstrapAdmin(browser, testInfo, pageHealthMonitor);
            const adminPage = admin.page;
            visitor = await openParty(browser, testInfo, pageHealthMonitor);
            const page = visitor.page;

            await test.step("admin: turns sample sign-in on", async () => {
              await setShowcaseSignIns(adminPage, db, true);
              showcaseOn = true;
            });

            await test.step("visitor: opens the sample freelancer account from the sign-in page and sees a populated dashboard", async () => {
              await page.goto("/login");
              const panel = page.getByRole("region", { name: "Explore with a sample account" });
              await expect(panel).toContainText("can act only on sample records");
              await panel.getByRole("button", { name: "Explore as a freelancer" }).click();
              await page.waitForURL(/\/dashboard(\?|$)/);
              await expect(mainHeading(page)).toContainText("Meera");
              const numbers = page.getByRole("region", { name: "Your work in numbers" });
              await expectStatCard(numbers, "Active projects", "3");
              await expect(numbers).toContainText("1 offer waiting for your answer");
              await expectStatCard(numbers, "Completed projects", "2");
              await expect(numbers).toContainText(/Proposals sent\s+[1-9]\d*\s/, { useInnerText: true });

              const accepted = await callServerAction(page, MARK_ALL_READ);
              expect(accepted.result, "a member action works while sample sign-in is on").toMatchObject({ ok: true });
            });

            const showcaseId = await db.userIdByEmail(E2E_SHOWCASE_EMAILS.FREELANCER);
            expect(await db.countDocuments("sessions", { userId: toObjectId(showcaseId) }), "the visitor's session").toBeGreaterThan(0);

            await test.step("admin: turns sample sign-in off; the visitor's next page and next server action are refused as signed out", async () => {
              await setShowcaseSignIns(adminPage, db, false);
              showcaseOn = false;
              const offAt = Date.now();

              await page.goto("/dashboard/projects");
              await page.waitForURL(/\/login\?next=/);
              await expect(page.getByRole("button", { name: "Explore as a freelancer" })).toHaveCount(0);
              const refused = await expectActionRefused(page, MARK_ALL_READ);
              expect(refused.code).toBe("UNAUTHENTICATED");
              expect(Date.now() - offAt, "refused long before the cookie cache would expire").toBeLessThan(COOKIE_CACHE_MS);

              expect(await db.countDocuments("sessions", { userId: toObjectId(showcaseId) }), "showcase sessions after turning it off").toBe(0);
              const audit = await (await db.collection("auditLogs")).find({ action: "demo.showcase_signed_out" }).sort({ createdAt: -1 }).limit(1).next();
              const metadata: unknown = audit?.metadata;
              expect(metadata, "the sign-out is audited with the count").toMatchObject({ reason: "showcase_logins_off", sessions: expect.any(Number) });
              expect((metadata as { sessions: number }).sessions).toBeGreaterThan(0);
            });
          });
        } finally {
          await closeParties([visitor, admin]);
          if (showcaseOn) {
            await db.withLock("platform-settings", "exclusive", async () => {
              const cleanup = await openBootstrapAdmin(browser, testInfo, pageHealthMonitor);
              try {
                await setShowcaseSignIns(cleanup.page, db, false);
              } finally {
                await closeParties([cleanup]);
              }
            });
          }
          // Leave no demo data for the next spec: reset through the guarded script.
          if (totalOf(await db.demoRecordCounts()) > 0) {
            await runTsxScript({ root, script: "scripts/demo.ts", args: ["reset", "--yes"], env: scriptEnv, label: "demo-reset" });
          }
        }
      },
      { holder: `showcase-sign-in (${testInfo.project.name})`, timeoutMs: 10 * 60_000, leaseMs: 15 * 60_000 },
    );
  });
});
