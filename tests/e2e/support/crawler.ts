// What: a breadth-first, same-origin link crawler for E2E specs: visits a[href] links, records each page's final status, redirects, console errors, page errors and FORGE's not-found or error screens served with HTTP 200 (streamed pages keep the status they started with).
// Inputs: a Playwright page (signed in or not), start paths, a page limit and optional skip rules; skips /api/, mailto:, tel:, javascript:, hash-only, sign-out/logout and download links.
// Outputs: a CrawlReport, crawlProblems(report) and expectCrawlHealthy(report) (throws listing broken links, failed loads, error screens, console and page errors).
import type { Page, Request, Response } from "@playwright/test";
import { matchesPattern, type Pattern } from "./page-health";

export interface CrawlOptions {
  /** Paths ("/", "/pricing") or absolute same-origin URLs to start from. */
  start: string | string[];
  /** Origin to stay on (pass the `baseURL` fixture); defaults to the page's current origin, or the project baseURL via a first page.goto. */
  baseURL?: string;
  /** Maximum number of pages to visit (default 40). */
  maxPages?: number;
  /** Maximum link depth from the start pages (default unlimited). */
  maxDepth?: number;
  /** Extra rule: return a reason to skip a URL, or null to keep it. */
  skip?: (url: URL) => string | null;
  waitUntil?: "load" | "domcontentloaded" | "networkidle";
  navigationTimeoutMs?: number;
  /** Headings of not-found and error screens (default SOFT_ERROR_TITLES): a page showing one is broken whatever its status. */
  softErrorTitles?: readonly string[];
}

/**
 * FORGE's not-found and error screens (src/app/not-found.tsx, error.tsx,
 * global-error.tsx and the area error boundaries' RouteError). A page with a
 * loading.tsx starts streaming with HTTP 200, so a missing record or a server
 * error in it shows one of these with status 200.
 */
export const SOFT_ERROR_TITLES = [
  "We could not find that page",
  "Something went wrong",
  "FORGE is having trouble right now",
  "This page could not be loaded",
] as const;

export interface RedirectHop {
  from: string;
  to: string;
  status: number;
}

export interface CrawledPage {
  /** The URL that was requested (normalised, no hash). */
  url: string;
  finalUrl: string;
  /** HTTP status of the final document response (null when navigation failed). */
  status: number | null;
  redirects: RedirectHop[];
  consoleErrors: string[];
  pageErrors: string[];
  /** The page that linked here (null for start pages). */
  referrer: string | null;
  depth: number;
  linksFound: number;
  error: string | null;
  /** The not-found or error screen the page showed (one of `softErrorTitles`), if any. */
  softError?: string | null;
}

export interface CrawlReport {
  origin: string;
  pages: CrawledPage[];
  skipped: Array<{ url: string; reason: string; referrer: string }>;
  /** True when the page limit stopped the crawl with links left in the queue. */
  truncated: boolean;
}

export interface LinkCandidate {
  /** The attribute exactly as written. */
  rawHref: string;
  /** Resolved absolute URL (anchor.href). */
  href: string;
  text: string;
  download: boolean;
}

const DOWNLOAD_EXTENSION = /\.(?:pdf|zip|csv|xlsx?|docx?|pptx?|txt|json|xml|png|jpe?g|gif|webp|svg|ico|mp4|mp3)$/i;
const SIGN_OUT = /\b(?:sign[\s-]?out|log[\s-]?out|logout|signout)\b/i;

/** Normalised crawl key: origin + path + query (the hash never changes the document). */
export function normaliseUrl(url: URL): string {
  return `${url.origin}${url.pathname}${url.search}`;
}

/** Why a link is not crawled, or null to crawl it. */
export function skipReason(link: LinkCandidate, origin: string): string | null {
  const raw = link.rawHref.trim();
  if (!raw) return "empty href";
  if (raw.startsWith("#")) return "hash-only link";
  if (/^(?:mailto|tel|sms|javascript|data|blob):/i.test(raw)) return `${raw.split(":")[0]?.toLowerCase()}: link`;
  if (link.download) return "download link";
  let url: URL;
  try {
    url = new URL(link.href);
  } catch {
    return "invalid URL";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return `${url.protocol} link`;
  if (url.origin !== origin) return "other origin";
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return "API route";
  if (url.pathname.startsWith("/_next/")) return "Next.js asset";
  if (SIGN_OUT.test(url.pathname) || SIGN_OUT.test(link.text)) return "sign-out link";
  if (DOWNLOAD_EXTENSION.test(url.pathname)) return "file download";
  return null;
}

async function redirectChain(response: Response | null): Promise<RedirectHop[]> {
  if (!response) return [];
  const requests: Request[] = [];
  let current: Request | null = response.request();
  while (current) {
    requests.unshift(current);
    current = current.redirectedFrom();
  }
  const hops: RedirectHop[] = [];
  for (let index = 0; index < requests.length - 1; index += 1) {
    const from = requests[index];
    const to = requests[index + 1];
    if (!from || !to) continue;
    const hopResponse = await from.response();
    hops.push({ from: from.url(), to: to.url(), status: hopResponse?.status() ?? 0 });
  }
  return hops;
}

/** Breadth-first crawl. Uses `page` for every visit (so its cookies decide what a signed-in user sees). */
export async function crawl(page: Page, options: CrawlOptions): Promise<CrawlReport> {
  const starts = Array.isArray(options.start) ? options.start : [options.start];
  const first = starts[0];
  if (!first) throw new Error("crawl: pass at least one start path");
  let base = options.baseURL;
  if (!base) {
    // Relative start paths resolve against the project's baseURL, which only page.goto knows.
    if (!/^https?:/i.test(page.url())) await page.goto(first, { waitUntil: "commit" });
    base = page.url();
  }
  const resolve = (value: string) => new URL(value, base);
  const origin = new URL(base).origin;
  const maxPages = options.maxPages ?? 40;
  const maxDepth = options.maxDepth ?? Number.POSITIVE_INFINITY;

  const report: CrawlReport = { origin, pages: [], skipped: [], truncated: false };
  const seen = new Set<string>();
  const queue: Array<{ url: string; referrer: string | null; depth: number }> = [];
  for (const start of starts) {
    const url = normaliseUrl(resolve(start));
    if (!seen.has(url)) {
      seen.add(url);
      queue.push({ url, referrer: null, depth: 0 });
    }
  }

  let consoleErrors: string[] = [];
  let pageErrors: string[] = [];
  const onConsole = (message: { type(): string; text(): string }) => {
    if (message.type() === "error" && !/^Failed to load resource: the server responded with a status of \d{3}/.test(message.text())) {
      consoleErrors.push(message.text());
    }
  };
  const onPageError = (error: Error) => pageErrors.push(error.message);
  page.on("console", onConsole);
  page.on("pageerror", onPageError);

  try {
    while (queue.length > 0) {
      if (report.pages.length >= maxPages) {
        report.truncated = true;
        break;
      }
      const item = queue.shift();
      if (!item) break;
      consoleErrors = [];
      pageErrors = [];
      const entry: CrawledPage = {
        url: item.url,
        finalUrl: item.url,
        status: null,
        redirects: [],
        consoleErrors: [],
        pageErrors: [],
        referrer: item.referrer,
        depth: item.depth,
        linksFound: 0,
        error: null,
      };
      let links: LinkCandidate[] = [];
      try {
        const response = await page.goto(item.url, {
          waitUntil: options.waitUntil ?? "load",
          timeout: options.navigationTimeoutMs ?? 30_000,
        });
        entry.status = response?.status() ?? null;
        entry.redirects = await redirectChain(response);
        entry.finalUrl = page.url();
        links = await page.$$eval("a[href]", (anchors) =>
          anchors.map((anchor) => ({
            rawHref: anchor.getAttribute("href") ?? "",
            href: (anchor as HTMLAnchorElement).href,
            text: (anchor.textContent ?? "").replace(/\s+/g, " ").trim(),
            download: anchor.hasAttribute("download"),
          })),
        );
        entry.softError = await page.evaluate((titles) => {
          // Status screens title their page with an h1; area error boundaries render an alert inside the shell.
          const texts = Array.from(document.querySelectorAll("h1, [role=alert] p")).map((element) => (element.textContent ?? "").replace(/\s+/g, " ").trim());
          return texts.find((text) => titles.includes(text)) ?? null;
        }, [...(options.softErrorTitles ?? SOFT_ERROR_TITLES)]);
      } catch (error) {
        entry.error = error instanceof Error ? error.message.split("\n")[0] ?? error.message : String(error);
      }
      entry.consoleErrors = [...consoleErrors];
      entry.pageErrors = [...pageErrors];
      entry.linksFound = links.length;
      report.pages.push(entry);

      if (item.depth >= maxDepth) continue;
      for (const link of links) {
        const reason = skipReason(link, origin);
        let url: URL | null = null;
        if (!reason) {
          url = new URL(link.href);
          const custom = options.skip?.(url) ?? null;
          if (custom) {
            report.skipped.push({ url: link.href, reason: custom, referrer: item.url });
            continue;
          }
        } else {
          if (reason !== "hash-only link") report.skipped.push({ url: link.href || link.rawHref, reason, referrer: item.url });
          continue;
        }
        const key = normaliseUrl(url);
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push({ url: key, referrer: item.url, depth: item.depth + 1 });
      }
    }
  } finally {
    page.off("console", onConsole);
    page.off("pageerror", onPageError);
  }
  return report;
}

export interface CrawlExpectations {
  /** Final statuses that are acceptable besides 2xx (e.g. [404] for a page that tests not-found links on purpose). */
  allowedStatuses?: number[];
  /** Console or page errors that are acceptable. */
  allowedConsoleErrors?: Pattern[];
  /** URLs (substring or RegExp) excluded from the checks. */
  ignoreUrls?: Pattern[];
}

/** Human-readable problems: broken links (final status >= 400, or a not-found or error screen), failed navigations, console errors, page errors. */
export function crawlProblems(report: CrawlReport, expectations: CrawlExpectations = {}): string[] {
  const allowedStatuses = new Set(expectations.allowedStatuses ?? []);
  const allowedConsole = expectations.allowedConsoleErrors ?? [];
  const ignored = expectations.ignoreUrls ?? [];
  const problems: string[] = [];
  for (const entry of report.pages) {
    if (ignored.some((pattern) => matchesPattern(pattern, entry.url))) continue;
    const from = entry.referrer ? ` (linked from ${entry.referrer})` : "";
    if (entry.error) problems.push(`${entry.url}: navigation failed: ${entry.error}${from}`);
    else if (entry.status === null) problems.push(`${entry.url}: no document response${from}`);
    else if (entry.status >= 400 && !allowedStatuses.has(entry.status)) {
      problems.push(`${entry.url}: HTTP ${entry.status} (final URL ${entry.finalUrl})${from}`);
    } else if (entry.softError) {
      problems.push(`${entry.url}: shows "${entry.softError}" with HTTP ${entry.status} (final URL ${entry.finalUrl})${from}`);
    }
    for (const message of [...entry.consoleErrors, ...entry.pageErrors]) {
      if (!allowedConsole.some((pattern) => matchesPattern(pattern, message))) problems.push(`${entry.url}: console/page error: ${message}`);
    }
  }
  return problems;
}

/** Throws one error listing every problem in the crawl (use inside a test or test.step). */
export function expectCrawlHealthy(report: CrawlReport, expectations: CrawlExpectations = {}): void {
  const problems = crawlProblems(report, expectations);
  if (report.pages.length === 0) problems.push("the crawl visited no pages");
  if (problems.length > 0) {
    throw new Error(`Crawl of ${report.origin} found ${problems.length} problem(s) in ${report.pages.length} page(s):\n- ${problems.join("\n- ")}`);
  }
}
