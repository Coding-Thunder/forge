// What: demo data safety end to end against forge_e2e: the harness seeds a small labelled demo batch (scripts/demo.ts, with the fixture showcase password), a super admin generates one more batch and runs the integrity checks on /admin/demo-data, a showcase account signs in and is refused checkout (never a paid membership), then the admin page resets the demo data. Real accounts, memberships, payment records and other real records are counted and compared before and after; a paying member's own records stay identical.
// Inputs: a new paying freelancer and a new super admin (made through the UI), the bootstrapped super admin's saved session, forge_e2e, the Razorpay simulator; the "demo-data" lock (one demo writer at a time, crawls wait) and the "platform-settings" lock (showcase sign-ins are switched on and off).
// Outputs: Playwright results tagged @smoke and @demo-safety.
import { ObjectId, type Document } from "mongodb";
import { E2E_DEMO_SHOWCASE_PASSWORD, E2E_SHOWCASE_EMAILS } from "../support/constants";
import { DEMO_CAPABLE_COLLECTIONS, toObjectId, type E2EDatabase } from "../support/db";
import { e2eProcessEnv } from "../support/env";
import { expect, test } from "../support/fixtures";
import { signIn, signOut } from "../support/flows/auth";
import { adminUi, createStaffAccount, openAdminArea, saveSettings } from "../support/flows/admin";
import { createMember } from "../support/flows/member";
import { confirmDialog, dataRow, definitionFor, mainHeading, toast } from "../support/flows/ui";
import { closeParties, openParty, type Party } from "../support/parties";
import { findProjectRoot, runTsxScript } from "../support/project";
import { expectActionRefused } from "../support/server-actions";

/** Real collections compared before and after: records normal use never hard-deletes (a client may delete a draft job, so for jobs only the published ones must remain). */
const REAL_COLLECTIONS = [
  "users",
  "subscriptions",
  "transactions",
  "invoices",
  "jobs",
  "proposals",
  "conversations",
  "messages",
  "notifications",
  "reviews",
  "freelancerProfiles",
  "clientProfiles",
] as const;

type RealSnapshot = Record<(typeof REAL_COLLECTIONS)[number], string[]>;

/**
 * Ids of the real (non-demo) records created before `bound` (an ObjectId made
 * from a time): later records belong to specs running in parallel.
 * `publishedJobsOnly` leaves out draft jobs (the "before" side).
 */
async function realRecords(db: E2EDatabase, bound: ObjectId, publishedJobsOnly: boolean): Promise<RealSnapshot> {
  const entries = await Promise.all(
    REAL_COLLECTIONS.map(async (name) => {
      const filter: Document = { isDemo: { $ne: true }, _id: { $lt: bound } };
      if (name === "jobs" && publishedJobsOnly) filter.status = { $ne: "DRAFT" };
      return [name, await db.idsOf(name, filter)] as const;
    }),
  );
  return Object.fromEntries(entries) as RealSnapshot;
}

/** The newest demo batch of a kind (its id names its row on the admin page), or null when there is none. */
async function latestBatchId(db: E2EDatabase, kind: "SEED" | "GENERATE"): Promise<string | null> {
  const batch = await (await db.collection("demoMetadata")).find({ kind }).sort({ startedAt: -1, _id: -1 }).limit(1).next();
  const batchId: unknown = batch?.batchId;
  return typeof batchId === "string" ? batchId : null;
}

/** Every record of one real member, as stored. */
async function memberRecords(db: E2EDatabase, userId: string): Promise<Record<string, Document[]>> {
  const id = toObjectId(userId);
  const find = async (name: string, filter: Document) => (await db.collection(name)).find(filter).sort({ _id: 1 }).toArray();
  return {
    users: await find("users", { _id: id }),
    subscriptions: await find("subscriptions", { user: id }),
    transactions: await find("transactions", { user: id }),
    invoices: await find("invoices", { user: id }),
    freelancerProfiles: await find("freelancerProfiles", { user: id }),
  };
}

async function demoUserIds(db: E2EDatabase): Promise<ObjectId[]> {
  return (await db.idsOf("users", { isDemo: true })).map((id) => new ObjectId(id));
}

function totalOf(counts: Record<string, number>): number {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

test.describe("demo data safety", { tag: ["@smoke", "@demo-safety"] }, () => {
  test("a small demo batch is seeded, generated, checked and reset while real records stay untouched, and demo accounts can never pay", async ({
    page,
    browser,
    db,
    sim,
    newAccount,
    pageHealthMonitor,
  }, testInfo) => {
    test.setTimeout(900_000);
    const root = findProjectRoot(__dirname);
    const scriptEnv = e2eProcessEnv(process.env, { DEMO_SHOWCASE_PASSWORD: E2E_DEMO_SHOWCASE_PASSWORD });
    const superAdminAccount = newAccount("SUPER_ADMIN");
    const memberAccount = newAccount("FREELANCER");
    let showcaseParty: Party | null = null;
    let showcaseOn = false;

    const member = await test.step("a real paying freelancer (its records are compared at the end)", async () => {
      const party = await openParty(browser, testInfo, pageHealthMonitor);
      try {
        return await createMember(party.page, db, memberAccount);
      } finally {
        await closeParties([party]);
      }
    });
    await test.step("a super admin made through the UI signs in", () =>
      createStaffAccount(page, db, superAdminAccount, "SUPER_ADMIN", { browser, testInfo, monitor: pageHealthMonitor }),
    );

    const setShowcaseSignIns = async (on: boolean) => {
      await page.goto("/admin/settings");
      await expect(mainHeading(page)).toHaveText("Platform settings");
      const toggle = page.getByRole("switch", { name: "Showcase sign-ins" });
      if ((await toggle.getAttribute("aria-checked")) !== String(on)) await toggle.click();
      await expect(toggle).toHaveAttribute("aria-checked", String(on));
      await saveSettings(page, db);
      showcaseOn = on;
    };

    // One demo writer at a time; crawls of the site wait (demo pages disappear during a reset).
    await db.withLock(
      "demo-data",
      "exclusive",
      async () => {
        try {
          // Records created from here on belong to specs running in parallel.
          const bound = ObjectId.createFromTime(Math.floor(Date.now() / 1000) - 1);
          const before = await realRecords(db, bound, true);
          const memberBefore = await memberRecords(db, member.userId);
          expect(totalOf(await db.demoRecordCounts()), "no demo data before the test").toBe(0);

          await test.step("seed: a small labelled demo batch with the two showcase accounts (scripts/demo.ts against forge_e2e)", async () => {
            const result = await runTsxScript({
              root,
              script: "scripts/demo.ts",
              args: ["seed", "--freelancers", "4", "--clients", "2", "--jobs", "4", "--proposals", "6", "--contracts", "2", "--reviews", "2", "--messages", "6", "--portfolio-projects", "3", "--notifications", "4", "--seed", "4242"],
              env: scriptEnv,
              label: "demo-seed",
              timeoutMs: 180_000,
            });
            expect(result.output).toContain(`Showcase accounts: ${E2E_SHOWCASE_EMAILS.FREELANCER}, ${E2E_SHOWCASE_EMAILS.CLIENT}`);
            const counts = await db.demoRecordCounts();
            expect(counts.users, "4 freelancers and 2 clients (the first of each is a showcase account)").toBe(6);
            expect(counts.jobs).toBe(4);
          });

          await test.step("admin: the demo data page shows the batch, generates one more small batch and every integrity check passes", async () => {
            await openAdminArea(page, "Demo data");
            await expect(adminUi.section(page, "Initial seed")).toContainText("The initial seed exists.");
            const showcase = adminUi.section(page, "Demo mode and sample accounts");
            await expect(definitionFor(showcase, "Sample freelancer")).toContainText(E2E_SHOWCASE_EMAILS.FREELANCER);

            const seedBatch = await latestBatchId(db, "SEED");
            expect(seedBatch, "the seed batch record").not.toBeNull();
            await expect(dataRow(page, "Demo data batches", seedBatch ?? "")).toContainText("Complete");
            const earlierGenerated = await latestBatchId(db, "GENERATE");

            const generate = adminUi.section(page, "Generate more");
            await generate.getByLabel("Jobs", { exact: true }).fill("2");
            await generate.getByLabel("Freelancers", { exact: true }).fill("1");
            await generate.getByLabel("Clients", { exact: true }).fill("1");
            await generate.getByRole("button", { name: "Generate batch" }).click();
            await expect(toast(page, "Generating started. Progress shows on this page.")).toBeVisible();
            const generatedBatch = await db.waitFor(
              async () => {
                const batchId = await latestBatchId(db, "GENERATE");
                return batchId === earlierGenerated ? null : batchId;
              },
              { message: "the generated batch record" },
            );
            // The page refreshes itself while the batch runs ("Running now"); the row turns Complete when it finishes.
            await expect(dataRow(page, "Demo data batches", generatedBatch)).toContainText("Complete", { timeout: 120_000 });
            await expect(adminUi.section(page, "Running now")).toHaveCount(0);
            expect((await db.demoRecordCounts()).users, "one more demo freelancer and client").toBe(8);

            const checks = adminUi.section(page, "Integrity checks");
            await checks.getByRole("button", { name: "Run checks" }).click();
            await expect(checks.getByText(/^All \d+ checks passed$/)).toBeVisible({ timeout: 60_000 });
            await expect(checks.getByText(/checks failed$/)).toHaveCount(0);
          });

          await test.step("demo accounts never hold a paid membership or a processed payment", async () => {
            const demoUsers = await demoUserIds(db);
            expect(demoUsers.length).toBe(8);
            expect(await db.countDocuments("subscriptions", { user: { $in: demoUsers }, isDemo: { $ne: true } }), "real memberships of demo accounts").toBe(0);
            expect(
              await db.countDocuments("transactions", {
                $or: [{ user: { $in: demoUsers } }, { counterparty: { $in: demoUsers } }],
                $and: [{ $or: [{ isDemo: { $ne: true } }, { provider: "RAZORPAY" }, { environment: { $in: ["LIVE", "TEST"] } }] }],
              }),
              "processed or real payment records of demo accounts",
            ).toBe(0);
            expect(await db.countDocuments("invoices", { isDemo: true }), "demo invoices").toBe(0);
          });

          await test.step("a showcase account signs in while showcase sign-ins are on, and checkout is refused", async () => {
            await db.withLock("platform-settings", "exclusive", async () => {
              await setShowcaseSignIns(true);
              showcaseParty = await openParty(browser, testInfo, pageHealthMonitor);
              const showcasePage = showcaseParty.page;
              await signIn(showcasePage, { email: E2E_SHOWCASE_EMAILS.FREELANCER, password: E2E_DEMO_SHOWCASE_PASSWORD });
              await showcasePage.waitForURL(/\/dashboard(\?|$)/);

              await showcasePage.goto("/membership");
              await expect(showcasePage.getByRole("alert").filter({ hasText: "This is a sample account" })).toContainText("never pay");
              await expect(showcasePage.getByRole("button", { name: /^Pay / })).toHaveCount(0);
              await showcasePage.goto("/dashboard/subscription");
              await expect(showcasePage.getByRole("alert").filter({ hasText: "Sample accounts never pay" })).toBeVisible();

              const showcaseId = await db.userIdByEmail(E2E_SHOWCASE_EMAILS.FREELANCER);
              const transactionsBefore = await db.countDocuments("transactions", { user: toObjectId(showcaseId) });
              for (const plan of ["MONTHLY", "ANNUAL"] as const) {
                const error = await expectActionRefused(showcasePage, {
                  file: "src/server/actions/billing.ts",
                  name: "createMembershipOrderAction",
                  path: "/membership",
                  input: { plan },
                });
                expect(error.code, `${plan} checkout for a demo account`).toBe("DEMO_RESTRICTED");
              }
              expect(await db.countDocuments("transactions", { user: toObjectId(showcaseId) }), "no payment record was created").toBe(transactionsBefore);
              const orders = (await sim.state()).orders.filter((order) => {
                const notes: unknown = order.notes;
                return typeof notes === "object" && notes !== null && (notes as Record<string, unknown>).userId === showcaseId;
              });
              expect(orders, "no Razorpay order was created for the demo account").toHaveLength(0);

              await page.goto(`/admin/users/${showcaseId}`);
              await expect(definitionFor(adminUi.section(page, "Membership"), "Status")).toHaveText("Sample account");

              await signOut(showcasePage);
              await closeParties([showcaseParty]);
              showcaseParty = null;
              await setShowcaseSignIns(false);
            });
          });

          await test.step("admin: resets the demo data from the page after typing the confirmation", async () => {
            await openAdminArea(page, "Demo data");
            await adminUi.section(page, "Reset demo data").getByRole("button", { name: "Reset demo data" }).click();
            await confirmDialog(page, "Reset demo data?", "Reset demo data", async (dialog) => {
              await expect(dialog.getByRole("button", { name: "Reset demo data", exact: true })).toBeDisabled();
              await dialog.getByRole("textbox", { name: /^Type RESET DEMO DATA to confirm/ }).fill("RESET DEMO DATA");
            });
            await expect(toast(page, /^Demo data reset\. [\d,]+ records? removed\.$/)).toBeVisible();
            await expect(adminUi.section(page, "Demo records")).toContainText("No demo data yet");
            const counts = await db.demoRecordCounts();
            for (const name of DEMO_CAPABLE_COLLECTIONS) expect.soft(counts[name], `demo ${name} after the reset`).toBe(0);
            for (const kind of ["SEED", "GENERATE"] as const) {
              await expect(dataRow(page, "Demo data batches", (await latestBatchId(db, kind)) ?? kind)).toContainText("Reset");
            }
          });

          await test.step("real records: the same accounts, memberships, payment records and other real records exist, and the member's records are identical", async () => {
            const after = await realRecords(db, bound, false);
            for (const name of REAL_COLLECTIONS) {
              if (name === "jobs") {
                const remaining = new Set(after.jobs);
                expect.soft(before.jobs.filter((id) => !remaining.has(id)), "real published jobs that disappeared").toEqual([]);
                continue;
              }
              expect.soft(after[name].length, `real ${name}: count before and after`).toBe(before[name].length);
              expect.soft(after[name], `real ${name}: the same records`).toEqual(before[name]);
            }
            expect(before.users.length, "real accounts were counted").toBeGreaterThan(1);
            expect(before.subscriptions.length, "real memberships were counted").toBeGreaterThan(0);
            expect(before.transactions.length, "real payment records were counted").toBeGreaterThan(0);
            expect(await memberRecords(db, member.userId), "the paying member's records").toEqual(memberBefore);
          });
        } finally {
          await closeParties([showcaseParty]);
          if (showcaseOn) await db.withLock("platform-settings", "exclusive", () => setShowcaseSignIns(false));
          // A failed run must not leave demo data for the next spec: reset it through the guarded script.
          if (totalOf(await db.demoRecordCounts()) > 0) {
            await runTsxScript({ root, script: "scripts/demo.ts", args: ["reset", "--yes"], env: scriptEnv, label: "demo-reset" });
          }
        }
      },
      { holder: `demo-safety (${testInfo.project.name})`, timeoutMs: 10 * 60_000, leaseMs: 15 * 60_000 },
    );
  });
});
