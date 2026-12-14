// What: Vitest tests of the E2E helper modules that need no browser: unique accounts and client IPs, email link extraction, crawler skip rules and problem reports, page-health allowlists, server action responses, polling, signature helpers.
// Inputs: pure functions from tests/e2e/support and tests/e2e/razorpay-sim.
// Outputs: assertions only.
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkoutSignature,
  forgedSignature,
  signaturesMatch,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  webhookSignature,
} from "../../e2e/razorpay-sim/signatures";
import { randomId } from "../../e2e/razorpay-sim/state";
import { clientIpFor, currentRunId, newAccount, newRunId, uniqueEmail } from "../../e2e/support/accounts";
import { E2E_EMAIL_DOMAIN, isE2eAccountEmail } from "../../e2e/support/constants";
import { crawlProblems, expectCrawlHealthy, normaliseUrl, skipReason, type CrawlReport, type LinkCandidate } from "../../e2e/support/crawler";
import { extractEmailLinks } from "../../e2e/support/db";
import { matchesPattern, PageHealthMonitor } from "../../e2e/support/page-health";
import { parseActionResponse } from "../../e2e/support/server-actions";
import { waitFor } from "../../e2e/support/wait";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("accounts", () => {
  it("makes unique emails on the E2E domain that name the role, run and worker", () => {
    vi.stubEnv("E2E_RUN_ID", "run42abc");
    const emails = new Set<string>();
    for (let index = 0; index < 2_000; index += 1) emails.add(uniqueEmail("FREELANCER", { workerIndex: 1, testId: "t1" }));
    expect(emails.size).toBe(2_000);
    const sample = uniqueEmail("SUPER_ADMIN", { workerIndex: 3, testId: "t2" });
    expect(sample).toMatch(new RegExp(`^e2e-super-admin-run42abc-w3-\\d+[0-9a-f]{4}@${E2E_EMAIL_DOMAIN.replace(/\./g, "\\.")}$`));
    expect(isE2eAccountEmail(sample)).toBe(true);
    expect(isE2eAccountEmail("someone@example.com")).toBe(false);
  });

  it("uses E2E_RUN_ID when it is a short id and a generated one otherwise", () => {
    vi.stubEnv("E2E_RUN_ID", "abc123");
    expect(currentRunId()).toBe("abc123");
    vi.stubEnv("E2E_RUN_ID", "not a valid id!");
    expect(currentRunId()).toMatch(/^[a-z0-9]{4,16}$/);
    expect(newRunId(Date.UTC(2026, 11, 11))).toMatch(/^[a-z0-9]{4,16}$/);
  });

  it("makes accounts whose passwords satisfy the sign-up rules", () => {
    const account = newAccount("CLIENT", { workerIndex: 0, testId: "t" });
    expect(account.role).toBe("CLIENT");
    expect(account.password.length).toBeGreaterThanOrEqual(10);
    expect(account.password.length).toBeLessThanOrEqual(128);
    expect(account.password.trim()).not.toBe("");
    expect(account.fullName).toMatch(/^E2E Client \w+$/);
    expect(newAccount("CLIENT", { workerIndex: 0, testId: "t" }).email).not.toBe(account.email);
  });

  it("gives each test its own client IP in 198.18.0.0/15, different per worker and per run", () => {
    const addresses = Array.from({ length: 4_000 }, () => clientIpFor({ workerIndex: 0 }, "runa"));
    expect(new Set(addresses).size).toBe(4_000);
    for (const address of addresses.slice(0, 50)) {
      expect(isIP(address)).toBe(4);
      expect(address).toMatch(/^198\.(18|19)\.\d{1,3}\.\d{1,3}$/);
    }
    const worker0 = new Set(Array.from({ length: 200 }, () => clientIpFor({ workerIndex: 0 }, "runb")));
    const worker1 = Array.from({ length: 200 }, () => clientIpFor({ workerIndex: 1 }, "runb"));
    expect(worker1.filter((address) => worker0.has(address))).toEqual([]);
    expect(clientIpFor({ workerIndex: 0 }, "runc")).not.toBe(clientIpFor({ workerIndex: 0 }, "rund"));
  });
});

describe("email links", () => {
  it("extracts decoded hrefs and plain-text URLs, without duplicates", () => {
    const link = "http://127.0.0.1:3200/api/auth/verify-email?token=abc.def&callbackURL=%2Fverify-email%3Fstatus%3Dverified";
    const links = extractEmailLinks({
      html: `<p><a href="${link.replace(/&/g, "&amp;")}">Verify email address</a></p><a href='http://127.0.0.1:3200/help'>Help</a>`,
      text: `Verify your email address:\n${link}\n\nThanks`,
    });
    expect(links).toContain(link);
    expect(links).toContain("http://127.0.0.1:3200/help");
    expect(links.filter((candidate) => candidate === link)).toHaveLength(1);
  });
});

describe("crawler rules", () => {
  const origin = "http://127.0.0.1:3200";
  const link = (rawHref: string, extra: Partial<LinkCandidate> = {}): LinkCandidate => ({
    rawHref,
    href: /^[a-z]+:/i.test(rawHref) ? rawHref : new URL(rawHref, `${origin}/`).toString(),
    text: "",
    download: false,
    ...extra,
  });

  it.each([
    ["/api/health", "API route"],
    ["/_next/static/chunk.js", "Next.js asset"],
    ["mailto:support@example.com", "mailto: link"],
    ["tel:+911234567890", "tel: link"],
    ["javascript:void(0)", "javascript: link"],
    ["#main", "hash-only link"],
    ["", "empty href"],
    ["/logout", "sign-out link"],
    ["/auth/sign-out", "sign-out link"],
    ["/invoices/123.pdf", "file download"],
    ["https://example.com/", "other origin"],
  ])("skips %s (%s)", (href, reason) => {
    expect(skipReason(link(href), origin)).toBe(reason);
  });

  it("skips links whose text says sign out, and download links; keeps normal pages", () => {
    expect(skipReason(link("/session/end", { text: "Sign out" }), origin)).toBe("sign-out link");
    expect(skipReason(link("/exports/latest", { download: true }), origin)).toBe("download link");
    expect(skipReason(link("/pricing"), origin)).toBeNull();
    expect(skipReason(link("/jobs?page=2"), origin)).toBeNull();
    expect(normaliseUrl(new URL(`${origin}/jobs?page=2#results`))).toBe(`${origin}/jobs?page=2`);
  });

  it("reports broken links, failed navigations and console errors, with allowlists", () => {
    const page = (url: string, extra: Partial<CrawlReport["pages"][number]> = {}) => ({
      url: `${origin}${url}`,
      finalUrl: `${origin}${url}`,
      status: 200,
      redirects: [],
      consoleErrors: [],
      pageErrors: [],
      referrer: `${origin}/`,
      depth: 1,
      linksFound: 0,
      error: null,
      ...extra,
    });
    const report: CrawlReport = {
      origin,
      truncated: false,
      skipped: [],
      pages: [
        page("/"),
        page("/gone", { status: 404 }),
        page("/broken", { status: 500 }),
        page("/timeout", { status: null, error: "Timeout 30000ms exceeded." }),
        page("/noisy", { consoleErrors: ["Hydration failed"], pageErrors: ["TypeError: x is undefined"] }),
      ],
    };
    const problems = crawlProblems(report);
    expect(problems).toHaveLength(5);
    expect(problems[0]).toContain("/gone: HTTP 404");
    expect(problems[2]).toContain("/timeout: navigation failed: Timeout");
    expect(crawlProblems(report, { allowedStatuses: [404], allowedConsoleErrors: [/Hydration/], ignoreUrls: ["/broken", "/timeout"] })).toEqual([
      `${origin}/noisy: console/page error: TypeError: x is undefined`,
    ]);
    expect(() => expectCrawlHealthy({ ...report, pages: [] })).toThrow(/visited no pages/);

    // A streamed page keeps HTTP 200 when it renders the not-found or error screen.
    const soft: CrawlReport = { ...report, pages: [page("/jobs/gone", { softError: "We could not find that page" }), page("/fine", { softError: null })] };
    expect(crawlProblems(soft)).toEqual([`${origin}/jobs/gone: shows "We could not find that page" with HTTP 200 (final URL ${origin}/jobs/gone) (linked from ${origin}/)`]);
  });
});

describe("page health", () => {
  it("fails on console errors, page errors and 5xx (unless allowed), never on 4xx", () => {
    const monitor = new PageHealthMonitor(["http://127.0.0.1:3200", undefined, "not a url"]);
    expect(monitor.watchedOrigins).toEqual(["http://127.0.0.1:3200"]);
    monitor.consoleErrors.push({ kind: "console", page: "/", message: "Warning: something broke" });
    monitor.pageErrors.push({ kind: "pageerror", page: "/", message: "Error: boom" });
    monitor.serverErrors.push({ kind: "http", page: "/", message: "HTTP 500", url: "http://127.0.0.1:3200/api/x", status: 500 });
    monitor.clientErrors.push({ kind: "http", page: "/", message: "HTTP 404", url: "http://127.0.0.1:3200/missing", status: 404 });
    expect(monitor.failures({ consoleErrors: [], serverErrors: [] }).map((problem) => problem.kind)).toEqual(["console", "pageerror", "http"]);
    expect(monitor.failures({ consoleErrors: ["something broke", /boom/], serverErrors: ["/api/x"] })).toEqual([]);
    expect(monitor.report().clientErrors).toHaveLength(1);
    expect(matchesPattern("abc", "xxabcxx")).toBe(true);
    expect(matchesPattern(/^abc$/, "xxabcxx")).toBe(false);
  });
});

describe("server action responses", () => {
  it("finds the ActionResult in its own RSC row or inlined in row 0, and nothing else", () => {
    const refused = { ok: false, error: { code: "FORBIDDEN", message: "You do not have access to this." } };
    expect(parseActionResponse(`0:{"a":"$@1","f":"","b":"build"}\n1:${JSON.stringify(refused)}\n`)).toEqual(refused);
    expect(parseActionResponse(`0:{"a":{"ok":true,"data":{"id":"x"}},"f":"","b":"build"}\n`)).toEqual({ ok: true, data: { id: "x" } });
    // Rows that only look similar: an error row, a result without a code, plain text.
    expect(parseActionResponse(`0:{"a":"$@1"}\n1:E{"digest":"123"}\n2:{"ok":false,"error":{"message":"no code"}}\nnot a row`)).toBeNull();
    expect(parseActionResponse("")).toBeNull();
  });
});

describe("polling", () => {
  it("returns the first truthy value and names what timed out", async () => {
    let calls = 0;
    await expect(waitFor(async () => (++calls >= 3 ? "ready" : null), { intervalMs: 5 })).resolves.toBe("ready");
    await expect(
      waitFor(
        async () => {
          throw new Error("still booting");
        },
        { timeoutMs: 50, intervalMs: 10, message: "the widget" },
      ),
    ).rejects.toThrow(/waiting for the widget\. Last error: still booting/);
  });
});

describe("signature helpers", () => {
  it("match Razorpay's formulas and compare in constant time", () => {
    const secret = "fixture_secret_not_real";
    const expected = createHmac("sha256", secret).update("order_A|pay_B").digest("hex");
    expect(checkoutSignature(secret, "order_A", "pay_B")).toBe(expected);
    expect(verifyCheckoutSignature(secret, "order_A", "pay_B", expected)).toBe(true);
    expect(verifyCheckoutSignature(secret, "order_A", "pay_C", expected)).toBe(false);
    const body = '{"event":"payment.captured"}';
    expect(webhookSignature(secret, body)).toBe(createHmac("sha256", secret).update(body).digest("hex"));
    expect(verifyWebhookSignature(secret, body, webhookSignature(secret, body))).toBe(true);
    expect(verifyWebhookSignature(secret, `${body} `, webhookSignature(secret, body))).toBe(false);
    const forged = forgedSignature(body);
    expect(forged).toMatch(/^[0-9a-f]{64}$/);
    expect(verifyWebhookSignature(secret, body, forged)).toBe(false);
    expect(signaturesMatch("abc", "abcd")).toBe(false);
  });

  it("makes Razorpay-style ids", () => {
    const ids = new Set(Array.from({ length: 1_000 }, () => randomId("pay")));
    expect(ids.size).toBe(1_000);
    for (const id of [...ids].slice(0, 20)) expect(id).toMatch(/^pay_[A-Za-z0-9]{14}$/);
  });
});
