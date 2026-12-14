// What: link crawls of FORGE: the public site signed out, and the app as a paid freelancer, a paid client and a super admin (each a new account made through the UI). Every same-origin page reached within the crawl limits must load without a broken link (final HTTP status 400 or more), a 5xx, a console error, an uncaught page error or a broken image, script or style; signed-in links never bounce to /login or /unauthorized.
// Inputs: new accounts (a client with a job and a freelancer who applied to it; a super admin promoted by the bootstrapped one), forge_e2e, the Razorpay simulator for the memberships; the "demo-data" lock, shared (demo records cannot appear or vanish mid-crawl while the demo-safety spec seeds or resets).
// Outputs: Playwright results tagged @smoke and @crawler; each crawl's report is attached (crawl-<who>.json) with a one-line summary annotation.
import type { Page, TestInfo } from "@playwright/test";
import { crawl, expectCrawlHealthy, type CrawlOptions, type CrawlReport } from "../support/crawler";
import type { E2EDatabase } from "../support/db";
import { expect, test } from "../support/fixtures";
import { createMemberPair, postAndApply } from "../support/flows/activity";
import { createStaffAccount } from "../support/flows/admin";
import type { PageHealthMonitor } from "../support/page-health";
import { closeParties, openParty, type Party } from "../support/parties";

const PUBLIC_PAGES = [
  "/",
  "/explore",
  "/categories",
  "/pricing",
  "/about",
  "/contact",
  "/terms",
  "/privacy",
  "/refund-policy",
  "/shipping-policy",
  "/login",
  "/register",
  "/forgot-password",
] as const;

/** The freelancer area's navigation (src/components/layout/nav.ts): crawled from each, so the phone layout (sidebar in a closed sheet) covers them too. */
const FREELANCER_AREAS = [
  "/dashboard",
  "/dashboard/jobs",
  "/dashboard/saved-jobs",
  "/dashboard/invitations",
  "/dashboard/applications",
  "/dashboard/projects",
  "/dashboard/earnings",
  "/dashboard/messages",
  "/dashboard/notifications",
  "/dashboard/profile",
  "/dashboard/portfolio",
  "/dashboard/subscription",
  "/dashboard/settings",
] as const;

const CLIENT_AREAS = [
  "/client/dashboard",
  "/client/jobs/create",
  "/client/jobs",
  "/client/applications",
  "/client/contracts",
  "/client/payments",
  "/client/messages",
  "/client/notifications",
  "/client/settings",
] as const;

const ADMIN_AREAS = [
  "/admin",
  "/admin/analytics",
  "/admin/users",
  "/admin/jobs",
  "/admin/applications",
  "/admin/contracts",
  "/admin/categories",
  "/admin/disputes",
  "/admin/reports",
  "/admin/payments",
  "/admin/subscriptions",
  "/admin/announcements",
  "/admin/demo-data",
  "/admin/audit-logs",
  "/admin/settings",
] as const;

/** Lock lease and wait: a crawl takes a few minutes; the demo-safety spec may hold the lock for several. */
const CRAWL_LOCK = { leaseMs: 15 * 60_000, timeoutMs: 12 * 60_000 } as const;

/**
 * Public detail pages of records other specs own: those specs pause, remove
 * and restore jobs and suspend accounts while this crawl runs, so following
 * them would test their timing, not this crawl's links. Records this test
 * made (`own`) are followed.
 */
function onlyOwnRecords(own: { slugs: readonly string[]; usernames: readonly string[] }): (url: URL) => string | null {
  return (url) => {
    const job = /^\/jobs\/([^/]+)(?:\/apply)?$/.exec(url.pathname);
    if (job?.[1] && !own.slugs.includes(decodeURIComponent(job[1]))) return "another spec's job (it may change while this crawl runs)";
    const profile = /^\/freelancers\/([^/]+)$/.exec(url.pathname);
    if (profile?.[1] && !own.usernames.includes(decodeURIComponent(profile[1]))) return "another spec's freelancer profile (it may change while this crawl runs)";
    return null;
  };
}

/**
 * Filter and category links (/jobs?category=…&skills=…, ?tab=…) open the
 * same page with other data: a few of each shape (path plus query parameter
 * names) are crawled, so the page budget reaches every distinct page.
 */
function fewFilterVariants(perShape = 3): (url: URL) => string | null {
  const allowed = new Set<string>();
  const perShapeCount = new Map<string, number>();
  return (url) => {
    if (url.search === "") return null;
    const key = `${url.pathname}${url.search}`;
    if (allowed.has(key)) return null;
    const shape = `${url.pathname}?${[...new URLSearchParams(url.search).keys()].sort().join("&")}`;
    const count = perShapeCount.get(shape) ?? 0;
    if (count >= perShape) return `another variant of ${shape} (${perShape} crawled)`;
    perShapeCount.set(shape, count + 1);
    allowed.add(key);
    return null;
  };
}

/** The first reason any rule gives, or null. */
function skipWhen(...rules: Array<(url: URL) => string | null>): (url: URL) => string | null {
  return (url) => {
    for (const rule of rules) {
      const reason = rule(url);
      if (reason) return reason;
    }
    return null;
  };
}

interface CrawlRun {
  who: string;
  page: Page;
  options: CrawlOptions;
  /** Signed in: no page may end on /login or /unauthorized. */
  signedIn: boolean;
  /** Paths the crawl must have visited (its start pages at least). */
  mustVisit: readonly string[];
}

/** Crawls under the shared "demo-data" lock, attaches the report and checks it. */
async function crawlAndCheck(run: CrawlRun, context: { db: E2EDatabase; monitor: PageHealthMonitor; testInfo: TestInfo; baseURL: string }): Promise<CrawlReport> {
  const { db, monitor, testInfo, baseURL } = context;
  const resourcesBefore = monitor.clientErrors.length;
  const report = await db.withLock("demo-data", "shared", () => crawl(run.page, { baseURL, ...run.options }), {
    ...CRAWL_LOCK,
    holder: `crawler: ${run.who} (${testInfo.project.name})`,
  });
  const slug = run.who.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  await testInfo.attach(`crawl-${slug}.json`, { body: JSON.stringify(report, null, 2), contentType: "application/json" });
  testInfo.annotations.push({
    type: "crawl",
    description: `${run.who}: ${report.pages.length} pages visited, ${report.skipped.length} links skipped${report.truncated ? " (page limit reached)" : ""}`,
  });

  expectCrawlHealthy(report);

  const visited = new Set(report.pages.map((entry) => new URL(entry.url).pathname));
  expect(run.mustVisit.filter((path) => !visited.has(path)), `${run.who}: pages the crawl must reach`).toEqual([]);

  // Images, scripts, styles and fonts of the visited pages (RSC prefetches of links are left to the link checks above).
  const brokenResources = monitor.clientErrors
    .slice(resourcesBefore)
    .filter((problem) => problem.method === "GET" && (problem.status === 404 || problem.status === 410) && !(problem.url ?? "").includes("_rsc="))
    .map((problem) => `${problem.message} on ${problem.page}`);
  expect(brokenResources, `${run.who}: no broken images, scripts or styles`).toEqual([]);

  if (run.signedIn) {
    const bounced = report.pages
      .filter((entry) => /^\/(?:login|unauthorized)$/.test(new URL(entry.finalUrl).pathname))
      .map((entry) => `${entry.url} ended on ${entry.finalUrl} (linked from ${entry.referrer ?? "a start page"})`);
    expect(bounced, `${run.who}: links never send a signed-in user to sign-in or "unauthorized"`).toEqual([]);
  }
  return report;
}

test.describe("link crawl", { tag: ["@smoke", "@crawler"] }, () => {
  test("the public site, signed out, has no broken links, server errors or console errors", async ({ page, db, pageHealthMonitor, baseURL }, testInfo) => {
    test.setTimeout(15 * 60_000);
    const report = await crawlAndCheck(
      {
        who: "Signed out",
        page,
        signedIn: false,
        options: { start: [...PUBLIC_PAGES], maxPages: 120, maxDepth: 3, skip: fewFilterVariants() },
        mustVisit: PUBLIC_PAGES,
      },
      { db, monitor: pageHealthMonitor, testInfo, baseURL: baseURL ?? "" },
    );
    // Member-only pages send a visitor to sign in instead of failing (§18).
    const jobs = report.pages.find((entry) => new URL(entry.url).pathname === "/jobs");
    expect(jobs, "the header's Find work link was crawled").toBeTruthy();
    expect(new URL(jobs?.finalUrl ?? baseURL ?? "").pathname, "a visitor following Find work is asked to sign in").toBe("/login");
  });

  test("a paid freelancer's and a paid client's app have no broken links, server errors or console errors", async ({
    page,
    browser,
    db,
    newAccount,
    pageHealthMonitor,
    baseURL,
  }, testInfo) => {
    test.setTimeout(20 * 60_000);
    const token = `cr${Date.now().toString(36)}w${testInfo.workerIndex}`;
    let freelancerParty: Party | null = null;
    try {
      freelancerParty = await openParty(browser, testInfo, pageHealthMonitor);
      const pages = { client: page, freelancer: freelancerParty.page };
      const accounts = { client: newAccount("CLIENT"), freelancer: newAccount("FREELANCER") };

      const { job, username, applicationPath } = await test.step("a paid client posts a job and a paid freelancer applies", async () => {
        await createMemberPair(pages, db, accounts);
        const applied = await postAndApply(pages, db, `Crawl check landing page ${token}`);
        const freelancer = await db.findUserByEmail(accounts.freelancer.email);
        if (!freelancer?.username) throw new Error("the freelancer has no username");
        return { job: applied, username: freelancer.username, applicationPath: `/dashboard/applications/${applied.proposalId}` };
      });
      const context = { db, monitor: pageHealthMonitor, testInfo, baseURL: baseURL ?? "" };
      const ownRecords = onlyOwnRecords({ slugs: [job.slug], usernames: [username] });
      const profilePath = `/freelancers/${encodeURIComponent(username)}`;
      // The freelancer area, the job they applied to, their proposal and their public profile.
      const freelancerStarts = [...FREELANCER_AREAS, `/jobs/${job.slug}`, applicationPath, profilePath];

      await test.step("crawl as the paid freelancer", async () => {
        await crawlAndCheck(
          {
            who: "Paid freelancer",
            page: pages.freelancer,
            signedIn: true,
            options: { start: freelancerStarts, maxPages: 150, maxDepth: 3, skip: skipWhen(ownRecords, fewFilterVariants()) },
            mustVisit: freelancerStarts,
          },
          context,
        );
      });

      await test.step("crawl as the paid client", async () => {
        // Their job's pages (manage and public) and the applicant's public profile, besides the client area.
        const clientStarts = [...CLIENT_AREAS, `/client/jobs/${job.jobId}`, `/jobs/${job.slug}`, profilePath];
        await crawlAndCheck(
          {
            who: "Paid client",
            page: pages.client,
            signedIn: true,
            options: { start: clientStarts, maxPages: 150, maxDepth: 3, skip: skipWhen(ownRecords, fewFilterVariants()) },
            mustVisit: clientStarts,
          },
          context,
        );
      });
    } finally {
      await closeParties([freelancerParty]);
    }
  });

  test("the super admin console has no broken links, server errors or console errors", async ({ page, browser, db, newAccount, pageHealthMonitor, baseURL }, testInfo) => {
    test.setTimeout(15 * 60_000);
    await createStaffAccount(page, db, newAccount("SUPER_ADMIN"), "SUPER_ADMIN", { browser, testInfo, monitor: pageHealthMonitor });
    // The console links every user, job and contract; public detail pages of other specs' records are left out (see onlyOwnRecords).
    await crawlAndCheck(
      {
        who: "Super admin",
        page,
        signedIn: true,
        options: {
          start: [...ADMIN_AREAS],
          maxPages: 200,
          maxDepth: 3,
          skip: skipWhen(onlyOwnRecords({ slugs: [], usernames: [] }), fewFilterVariants()),
        },
        mustVisit: ADMIN_AREAS,
      },
      { db, monitor: pageHealthMonitor, testInfo, baseURL: baseURL ?? "" },
    );
  });
});
