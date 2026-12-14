// What: extra browser sessions for multi-party E2E journeys (the other side of a hire, a second applicant, the bootstrapped super admin): each is a new context with the test project's device, locale and time zone, its own client IP, and the test's page-health watch.
// Inputs: the Playwright browser, the test's TestInfo (project settings, worker for the client IP), its PageHealthMonitor fixture and optionally a saved storage state (an already signed-in session).
// Outputs: { context, page } per party; closeParties() closes them (call it in the test's finally block).
import type { Browser, BrowserContext, Page, TestInfo } from "@playwright/test";
import { clientIpFor } from "./accounts";
import { E2E_APP_URL } from "./constants";
import type { PageHealthMonitor } from "./page-health";

export interface Party {
  context: BrowserContext;
  page: Page;
}

export interface PartyOptions {
  /** A storage state file (cookies) to start from, e.g. the bootstrapped super admin's session. */
  storageState?: string;
}

/**
 * A second (third, ...) person in the same test. Console errors, page errors
 * and 5xx responses in its pages fail the test like those of the main page.
 */
export async function openParty(browser: Browser, testInfo: TestInfo, monitor: PageHealthMonitor, options: PartyOptions = {}): Promise<Party> {
  const use = testInfo.project.use;
  const context = await browser.newContext({
    baseURL: use.baseURL ?? E2E_APP_URL,
    viewport: use.viewport,
    userAgent: use.userAgent,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    locale: use.locale,
    timezoneId: use.timezoneId,
    extraHTTPHeaders: { "X-Forwarded-For": clientIpFor(testInfo) },
    storageState: options.storageState,
  });
  monitor.watchContext(context);
  return { context, page: await context.newPage() };
}

/** Closes every party's context (closing one twice is harmless). */
export async function closeParties(parties: readonly (Party | null | undefined)[]): Promise<void> {
  await Promise.all(parties.map((party) => party?.context.close()));
}
