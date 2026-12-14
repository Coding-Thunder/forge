// What: collects page health problems during a Playwright test: console errors, uncaught page errors, and HTTP 4xx/5xx responses from the app (and simulator) origins.
// Inputs: the browser context's pages; the watched origins (baseURL, simulator, every main-frame origin); allowlists from the test.
// Outputs: a report (attached to the test) and the list of failures (console/page errors and 5xx not allowed); 4xx are reported only.
import type { BrowserContext, Page, Response } from "@playwright/test";

export type Pattern = string | RegExp;

export interface HealthProblem {
  kind: "console" | "pageerror" | "http";
  /** Page URL when the problem happened. */
  page: string;
  message: string;
  /** For HTTP problems. */
  url?: string;
  status?: number;
  method?: string;
}

export interface PageHealthReport {
  consoleErrors: HealthProblem[];
  pageErrors: HealthProblem[];
  serverErrors: HealthProblem[];
  clientErrors: HealthProblem[];
}

/**
 * Chrome logs every failed resource load as a console error. The HTTP status
 * is tracked from the response itself (4xx reported, 5xx failing), so these
 * duplicates are not counted as console errors. Network failures
 * ("net::ERR_...") still are.
 */
const RESOURCE_STATUS_MESSAGE = /^Failed to load resource: the server responded with a status of \d{3}/;

export function originOf(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const origin = new URL(url).origin;
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

export function matchesPattern(pattern: Pattern, value: string): boolean {
  return typeof pattern === "string" ? value.includes(pattern) : pattern.test(value);
}

export class PageHealthMonitor {
  readonly consoleErrors: HealthProblem[] = [];
  readonly pageErrors: HealthProblem[] = [];
  readonly serverErrors: HealthProblem[] = [];
  readonly clientErrors: HealthProblem[] = [];
  private readonly origins = new Set<string>();
  private readonly watched = new WeakSet<Page>();

  constructor(origins: Array<string | undefined | null>) {
    for (const value of origins) {
      const origin = originOf(value);
      if (origin) this.origins.add(origin);
    }
  }

  get watchedOrigins(): string[] {
    return [...this.origins];
  }

  watchContext(context: BrowserContext): void {
    for (const page of context.pages()) this.watchPage(page);
    context.on("page", (page) => this.watchPage(page));
  }

  watchPage(page: Page): void {
    if (this.watched.has(page)) return;
    this.watched.add(page);
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const text = message.text();
      if (RESOURCE_STATUS_MESSAGE.test(text)) return;
      const location = message.location();
      const where = location.url ? ` (${location.url}:${location.lineNumber}:${location.columnNumber})` : "";
      this.consoleErrors.push({ kind: "console", page: page.url(), message: `${text}${where}` });
    });
    page.on("pageerror", (error) => {
      this.pageErrors.push({ kind: "pageerror", page: page.url(), message: error.stack ?? `${error.name}: ${error.message}` });
    });
    page.on("framenavigated", (frame) => {
      if (frame !== page.mainFrame()) return;
      const origin = originOf(frame.url());
      if (origin) this.origins.add(origin);
    });
    page.on("response", (response) => this.recordResponse(page, response));
  }

  private recordResponse(page: Page, response: Response): void {
    const status = response.status();
    if (status < 400) return;
    const url = response.url();
    const origin = originOf(url);
    if (!origin || !this.origins.has(origin)) return;
    const method = response.request().method();
    const problem: HealthProblem = {
      kind: "http",
      page: page.url(),
      url,
      status,
      method,
      message: `HTTP ${status} for ${method} ${url}`,
    };
    if (status >= 500) this.serverErrors.push(problem);
    else this.clientErrors.push(problem);
  }

  report(): PageHealthReport {
    return {
      consoleErrors: [...this.consoleErrors],
      pageErrors: [...this.pageErrors],
      serverErrors: [...this.serverErrors],
      clientErrors: [...this.clientErrors],
    };
  }

  /** Console errors and uncaught page errors not matched by `allowedConsoleErrors`, plus 5xx responses whose URL is not allowed. */
  failures(allowed: { consoleErrors: readonly Pattern[]; serverErrors: readonly Pattern[] }): HealthProblem[] {
    const consoleAllowed = (problem: HealthProblem) => allowed.consoleErrors.some((pattern) => matchesPattern(pattern, problem.message));
    return [
      ...this.consoleErrors.filter((problem) => !consoleAllowed(problem)),
      ...this.pageErrors.filter((problem) => !consoleAllowed(problem)),
      ...this.serverErrors.filter((problem) => !allowed.serverErrors.some((pattern) => matchesPattern(pattern, problem.url ?? ""))),
    ];
  }
}

export function formatProblems(problems: readonly HealthProblem[]): string {
  return problems.map((problem, index) => `${index + 1}. [${problem.kind}] ${problem.message}\n   on ${problem.page}`).join("\n");
}
