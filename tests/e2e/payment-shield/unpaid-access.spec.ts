// What: the Payment Shield against unpaid accounts of both roles in every unpaid state: every member-only page in src/server/access/policy.ts sends them to the membership checkout (the wizard's membership step before setup is finished, /membership?next=<path> after), no member data reaches the browser, and member-only route handlers refuse direct calls (401/402/403); membership-exempt pages and uploads keep working.
// Inputs: accounts created through the UI in each state (support/flows/shield.ts), real records from a paying client and freelancer (support/marketplace.ts), the policy module (support/policy.ts).
// Outputs: Playwright results tagged @payment-shield; soft assertions list every page or route that let an unpaid account through.
import type { Page } from "@playwright/test";
import { E2E_APP_URL } from "../support/constants";
import { pngFile, textFile } from "../support/files";
import { type MemberRole } from "../support/flows/onboarding";
import { createUnpaidAccount, LAPSED_STATES, NEVER_PAID_STATES, type UnpaidAccount, type UnpaidState } from "../support/flows/shield";
import { mainHeading } from "../support/flows/ui";
import { expect, test, type MarketplaceSample } from "../support/marketplace";
import { concretePath, exemptPages, memberOnlyApiRoutes, memberOnlyPages } from "../support/policy";

const ROLES: readonly MemberRole[] = ["FREELANCER", "CLIENT"];
const STATES: readonly UnpaidState[] = [...NEVER_PAID_STATES, ...LAPSED_STATES];
/** A well-formed id that matches no record (contracts and conversations the unpaid account could never reach). */
const UNKNOWN_ID = "6b0000000000000000000001";

/** A concrete path for a member-only page pattern, pointing at real records where the sample has them. */
function samplePath(pattern: string, sample: MarketplaceSample, ownUsername: string | null): string {
  const id = pattern.startsWith("/dashboard/applications/") ? sample.proposalId : pattern.startsWith("/client/jobs/") ? sample.jobId : UNKNOWN_ID;
  return concretePath(pattern, { slug: sample.slug, username: ownUsername ?? sample.freelancerUsername, id });
}

/** Where the Payment Shield sends this account from a member-only page. */
function lockedTarget(unpaid: UnpaidAccount, path: string): (url: URL) => boolean {
  return unpaid.setupComplete
    ? (url) => url.pathname === "/membership" && url.searchParams.get("next") === path
    : (url) => url.pathname === "/onboarding";
}

async function uploadAs(page: Page, purpose: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  return page.request.post("/api/uploads", { headers: { Origin: E2E_APP_URL }, multipart: { purpose, file } });
}

test.describe("Payment Shield: unpaid accounts", { tag: "@payment-shield" }, () => {
  for (const role of ROLES) {
    for (const state of STATES) {
      test(`${role.toLowerCase()}, ${state}: member-only pages lead to the membership checkout and member-only route handlers refuse`, async ({
        page,
        db,
        sim,
        newAccount,
        marketplace,
      }) => {
        test.setTimeout(180_000);
        const unpaid = await test.step(`create a ${role.toLowerCase()} account: ${state}`, () => createUnpaidAccount(page, db, sim, newAccount(role), state));
        const ownUsername = role === "FREELANCER" ? ((await db.userById(unpaid.userId))?.username ?? null) : null;
        const pages = memberOnlyPages(role);
        expect(pages.length, "the policy lists member-only pages for the role").toBeGreaterThan(10);

        await test.step(`every member-only page in the policy (${pages.length}) leads to the membership checkout`, async () => {
          for (const entry of pages) {
            const path = samplePath(entry.pattern, marketplace, ownUsername);
            await page.goto(path);
            await expect.soft(page, `${path} → ${unpaid.setupComplete ? "/membership?next=" : "/onboarding"}`).toHaveURL(lockedTarget(unpaid, path));
            // Both targets are titled "Membership": the /membership page, or the wizard's membership step.
            await expect.soft(mainHeading(page), `${path} shows the membership checkout`).toHaveText("Membership");
            await expect.soft(page.locator("body"), `${path} shows no member data`).not.toContainText(marketplace.secret);
          }
        });

        await test.step("the raw responses of member-only job pages carry no job data", async () => {
          const paths = [`/jobs/${marketplace.slug}`, ...(role === "FREELANCER" ? [`/jobs/${marketplace.slug}/apply`] : [`/client/jobs/${marketplace.jobId}`])];
          for (const path of paths) {
            const response = await page.request.get(path, { maxRedirects: 0 });
            expect.soft(response.status(), `${path} status`).toBeLessThan(500);
            const body = await response.text();
            expect.soft(body, `${path} body: the description`).not.toContain(marketplace.secret);
            expect.soft(body, `${path} body: the title`).not.toContain(marketplace.title);
          }
        });

        await test.step("member-only route handlers refuse direct calls", async () => {
          const expected = unpaid.setupComplete ? { status: 402, code: "MEMBERSHIP_REQUIRED" } : { status: 403, code: "FORBIDDEN" };
          for (const entry of memberOnlyApiRoutes()) {
            const path = concretePath(entry.pattern, { id: UNKNOWN_ID });
            const response = await page.request.get(path);
            expect.soft(response.status(), `GET ${path}`).toBe(expected.status);
            expect.soft(((await response.json()) as { error?: { code?: string } }).error?.code, `GET ${path} error code`).toBe(expected.code);
          }

          const upload = await uploadAs(page, "MESSAGE_ATTACHMENT", { name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("A message attachment.\n") });
          expect.soft(upload.status(), "POST /api/uploads (MESSAGE_ATTACHMENT)").toBe(402);
          expect.soft(((await upload.json()) as { error?: { code?: string } }).error?.code).toBe("MEMBERSHIP_REQUIRED");

          const file = await page.request.get(marketplace.attachmentUrl, { maxRedirects: 0 });
          expect.soft(file.status(), `GET ${marketplace.attachmentUrl} (a private job attachment)`).toBe(402);
          expect.soft(await file.text(), "the private file's bytes").not.toContain(marketplace.secret);
        });
      });
    }

    test(`${role.toLowerCase()} who never paid: the setup pages, checkout status and exempt uploads work; other pages wait for setup`, async ({
      page,
      db,
      sim,
      newAccount,
    }) => {
      test.setTimeout(120_000);
      const unpaid = await createUnpaidAccount(page, db, sim, newAccount(role), "pending");
      const statusUrl = page.url();
      const txId = new URL(statusUrl).searchParams.get("tx");
      expect(txId, "the pending checkout's transaction").toBeTruthy();

      for (const entry of exemptPages(role)) {
        await test.step(entry.pattern, async () => {
          if (entry.pattern === "/invoices/[id]") return; // never paid: no invoice exists
          const path = entry.pattern === "/membership/status" ? `/membership/status?tx=${txId}` : entry.pattern;
          await page.goto(path);
          if (entry.allowIncompleteOnboarding) {
            const expectedPath = entry.pattern;
            await expect(page, `${path} opens before setup is finished`).toHaveURL((url) => url.pathname === expectedPath);
            await expect(mainHeading(page)).toHaveText(entry.pattern === "/membership/status" ? "Payment status" : "Membership");
          } else {
            // §12: an unfinished setup is completed first (the wizard's membership step); the page opens once setup is done.
            await expect(page, `${path} waits for setup`).toHaveURL((url) => url.pathname === "/onboarding");
            await expect(mainHeading(page)).toHaveText("Membership");
          }
        });
      }

      await test.step("exempt route handlers: picture uploads and the notification summary", async () => {
        const avatar = await uploadAs(page, "AVATAR", { name: "me.png", mimeType: "image/png", buffer: pngFile("me.png").buffer });
        expect(avatar.status(), await avatar.text()).toBe(201);
        const summary = await page.request.get("/api/notifications/summary");
        expect(summary.status()).toBe(200);
      });
      expect(unpaid.setupComplete).toBe(false);
    });

    test(`${role.toLowerCase()} whose membership expired: every membership-exempt page opens without a membership`, async ({ page, db, sim, newAccount }) => {
      test.setTimeout(120_000);
      const unpaid = await createUnpaidAccount(page, db, sim, newAccount(role), "expired");
      const [invoice] = await db.invoicesFor(unpaid.userId);
      const transaction = await db.latestTransaction(unpaid.userId, "SUBSCRIPTION_PAYMENT");
      expect(invoice, "the earlier payment's invoice").toBeTruthy();
      const invoiceId = String(invoice?._id);
      const home = role === "FREELANCER" ? "/dashboard" : "/client/dashboard";

      for (const entry of exemptPages(role)) {
        await test.step(entry.pattern, async () => {
          const path =
            entry.pattern === "/membership/status"
              ? `/membership/status?tx=${transaction?._id.toHexString() ?? ""}`
              : concretePath(entry.pattern, { id: invoiceId });
          await page.goto(path);
          if (entry.pattern === "/onboarding") {
            // Setup is finished: the wizard hands over to the home page, which is member-only.
            await expect(page).toHaveURL((url) => url.pathname === "/membership" && url.searchParams.get("next") === home);
            return;
          }
          const expectedPath = new URL(path, E2E_APP_URL).pathname;
          await expect(page, `${path} opens without a membership`).toHaveURL((url) => url.pathname === expectedPath);
          await expect(mainHeading(page)).toBeVisible();
          await expect(page.getByRole("heading", { name: /went wrong|not found/i })).toHaveCount(0);
        });
      }

      await test.step("exempt route handlers: picture uploads and the notification summary", async () => {
        const logo = await uploadAs(page, role === "CLIENT" ? "COMPANY_LOGO" : "PORTFOLIO_IMAGE", {
          name: "picture.png",
          mimeType: "image/png",
          buffer: pngFile("picture.png").buffer,
        });
        expect(logo.status(), await logo.text()).toBe(201);
        expect((await page.request.get("/api/notifications/summary")).status()).toBe(200);
        const deliverable = await uploadAs(page, "DELIVERABLE", textFile("work.txt"));
        expect(deliverable.status(), "non-exempt purposes still need a membership").toBe(402);
      });
    });
  }

  test("signed-out visitors: member-only pages ask them to sign in; route handlers answer 401", async ({ page, marketplace }) => {
    for (const entry of [...memberOnlyPages("FREELANCER"), ...memberOnlyPages("CLIENT")]) {
      const path = samplePath(entry.pattern, marketplace, null);
      await page.goto(path);
      await expect.soft(page, `${path} → /login?next=`).toHaveURL((url) => url.pathname === "/login" && url.searchParams.get("next") === path);
      await expect.soft(page.locator("body")).not.toContainText(marketplace.secret);
    }
    for (const entry of memberOnlyApiRoutes()) {
      const path = concretePath(entry.pattern, { id: UNKNOWN_ID });
      expect.soft((await page.request.get(path)).status(), `GET ${path}`).toBe(401);
    }
    const upload = await uploadAs(page, "MESSAGE_ATTACHMENT", textFile("note.txt"));
    expect.soft(upload.status(), "POST /api/uploads").toBe(401);
    const file = await page.request.get(marketplace.attachmentUrl, { maxRedirects: 0 });
    expect.soft([401, 404], `GET ${marketplace.attachmentUrl}`).toContain(file.status());
    expect.soft(await file.text()).not.toContain(marketplace.secret);
  });
});
