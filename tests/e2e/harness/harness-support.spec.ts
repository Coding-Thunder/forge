// What: browser self-tests of the harness support code: the per-test X-Forwarded-For header, the page-health monitor (what fails and what is only reported) and the link crawler.
// Inputs: local throwaway HTTP servers on 127.0.0.1 (no app needed; runs with E2E_SIM_ONLY=1).
// Outputs: assertions on the requests those servers received and on the monitor's and crawler's reports.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { crawl, crawlProblems, expectCrawlHealthy } from "../support/crawler";
import { expect, test } from "../support/fixtures";
import { PageHealthMonitor } from "../support/page-health";
import { startWebhookReceiver } from "../support/webhook-receiver";

/** A tiny site for the crawler: links of every kind, a 404, a redirect and a page with a console error. */
async function startCrawlSite(): Promise<{ url: string; close: () => Promise<void> }> {
  const page = (title: string, body: string) =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;
  const routes: Record<string, { status: number; html?: string; location?: string }> = {
    "/": {
      status: 200,
      html: page(
        "Home",
        [
          '<a href="/a">A</a>',
          '<a href="/b">B</a>',
          '<a href="/missing">Missing</a>',
          '<a href="/redirect">Redirect</a>',
          '<a href="/a#section">A again (hash)</a>',
          '<a href="#top">Top</a>',
          '<a href="/api/data">API</a>',
          '<a href="mailto:someone@example.com">Mail</a>',
          '<a href="tel:+911234567890">Call</a>',
          '<a href="javascript:void(0)">Script</a>',
          '<a href="/logout">Log out</a>',
          '<a href="/account/end">Sign out</a>',
          '<a href="/files/report.pdf">Report</a>',
          '<a href="/export" download>Export</a>',
          '<a href="https://example.com/elsewhere">Elsewhere</a>',
        ].join(" "),
      ),
    },
    "/a": { status: 200, html: page("A", '<a href="/">Home</a> <a href="/c">C</a>') },
    "/b": { status: 200, html: page("B", '<a href="/a?x=1">A with a query</a><script>console.error("crawler self-test: broken widget")</script>') },
    "/c": { status: 200, html: page("C", "") },
    "/redirect": { status: 302, location: "/c" },
  };
  const server: Server = createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const route = routes[pathname] ?? { status: 404, html: page("Not found", "") };
    if (route.location) {
      res.writeHead(route.status, { Location: route.location });
      res.end();
      return;
    }
    res.writeHead(route.status, { "Content-Type": "text/html; charset=utf-8" });
    res.end(route.html);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

test.describe("harness support", { tag: "@harness" }, () => {
  test("pages and API requests of a test carry its own X-Forwarded-For address", async ({ page, request, clientIp }) => {
    expect(clientIp).toMatch(/^198\.(18|19)\.\d{1,3}\.\d{1,3}$/);
    const receiver = await startWebhookReceiver();
    try {
      await page.goto(`${receiver.url}/from-page`);
      await request.get(`${receiver.url}/from-request-fixture`);
      const received = await receiver.waitForRequests(2);
      const byPath = new Map(received.map((entry) => [entry.path, entry]));
      expect(byPath.get("/from-page")?.headers["x-forwarded-for"]).toBe(clientIp);
      expect(byPath.get("/from-request-fixture")?.headers["x-forwarded-for"]).toBe(clientIp);
    } finally {
      await receiver.close();
    }
  });

  test("page health: console errors, page errors and 5xx fail; 4xx is only reported; allowlists apply", async ({ browser }) => {
    const server = await startWebhookReceiver({
      status: (request) => (request.path.startsWith("/server-error") ? 503 : request.path.startsWith("/missing") ? 404 : 200),
    });
    // A separate context: the automatic page-health fixture must not fail this test for the errors it provokes.
    const context = await browser.newContext();
    try {
      const monitor = new PageHealthMonitor([server.url]);
      monitor.watchContext(context);
      const page = await context.newPage();
      await page.goto(`${server.url}/start`);
      await page.evaluate(async () => {
        console.error("harness self-test: console error");
        await fetch("/missing");
        await fetch("/server-error");
        setTimeout(() => {
          throw new Error("harness self-test: uncaught error");
        }, 0);
      });
      await expect.poll(() => monitor.pageErrors.length).toBe(1);

      const report = monitor.report();
      expect(report.consoleErrors.map((problem) => problem.message)).toEqual([expect.stringContaining("harness self-test: console error")]);
      expect(report.pageErrors[0]?.message).toContain("harness self-test: uncaught error");
      expect(report.clientErrors.map((problem) => [problem.status, new URL(problem.url ?? "").pathname])).toEqual([[404, "/missing"]]);
      expect(report.serverErrors.map((problem) => [problem.status, new URL(problem.url ?? "").pathname])).toEqual([[503, "/server-error"]]);

      expect(monitor.failures({ consoleErrors: [], serverErrors: [] }).map((problem) => problem.kind).sort()).toEqual(["console", "http", "pageerror"]);
      expect(monitor.failures({ consoleErrors: [/harness self-test/], serverErrors: ["/server-error"] })).toEqual([]);
    } finally {
      await context.close();
      await server.close();
    }
  });

  test("crawler: same-origin breadth-first crawl with statuses, redirects, console errors and skip rules", async ({ browser }) => {
    const site = await startCrawlSite();
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      const report = await crawl(page, { start: "/", baseURL: site.url, maxPages: 20 });
      const visited = report.pages.map((entry) => new URL(entry.url).pathname + new URL(entry.url).search);
      expect(visited).toEqual(["/", "/a", "/b", "/missing", "/redirect", "/c", "/a?x=1"]);
      expect(report.truncated).toBe(false);

      const byPath = new Map(report.pages.map((entry) => [new URL(entry.url).pathname + new URL(entry.url).search, entry]));
      expect(byPath.get("/missing")?.status).toBe(404);
      expect(byPath.get("/redirect")).toMatchObject({ status: 200, finalUrl: `${site.url}/c` });
      expect(byPath.get("/redirect")?.redirects).toEqual([{ from: `${site.url}/redirect`, to: `${site.url}/c`, status: 302 }]);
      expect(byPath.get("/b")?.consoleErrors).toEqual(["crawler self-test: broken widget"]);
      expect(byPath.get("/c")).toMatchObject({ depth: 2, referrer: `${site.url}/a` });

      const reasons = Object.fromEntries(report.skipped.map((entry) => [entry.url, entry.reason]));
      expect(reasons).toMatchObject({
        [`${site.url}/api/data`]: "API route",
        "mailto:someone@example.com": "mailto: link",
        "tel:+911234567890": "tel: link",
        "javascript:void(0)": "javascript: link",
        [`${site.url}/logout`]: "sign-out link",
        [`${site.url}/account/end`]: "sign-out link",
        [`${site.url}/files/report.pdf`]: "file download",
        [`${site.url}/export`]: "download link",
        "https://example.com/elsewhere": "other origin",
      });

      const problems = crawlProblems(report);
      expect(problems).toHaveLength(2);
      expect(problems.join("\n")).toContain("/missing: HTTP 404");
      expect(problems.join("\n")).toContain("broken widget");
      expect(() => expectCrawlHealthy(report)).toThrow(/2 problem\(s\) in 7 page\(s\)/);
      expect(() => expectCrawlHealthy(report, { allowedStatuses: [404], allowedConsoleErrors: [/broken widget/] })).not.toThrow();

      const limited = await crawl(page, { start: "/", baseURL: site.url, maxPages: 3 });
      expect(limited.pages).toHaveLength(3);
      expect(limited.truncated).toBe(true);
    } finally {
      await context.close();
      await site.close();
    }
  });
});
