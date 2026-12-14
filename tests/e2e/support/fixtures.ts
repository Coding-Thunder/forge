// What: the Playwright `test`/`expect` every FORGE E2E spec imports: page-health checks, a unique client IP per test, the E2E database helper, the simulator client, unique accounts.
// Inputs: test.use({ allowedConsoleErrors, allowedServerErrors, pageHealth }) per file or describe block; the Playwright config (baseURL).
// Outputs: fixtures `db` and `sim` (worker-scoped), `pageHealthMonitor`, `clientIp`, `uniqueEmail(role)`, `newAccount(role)` (test-scoped).
import { test as base, expect } from "@playwright/test";
import { clientIpFor, newAccount, uniqueEmail, type AccountRole, type TestAccount } from "./accounts";
import { SIM_URL } from "./constants";
import { E2EDatabase } from "./db";
import { formatProblems, PageHealthMonitor, type Pattern } from "./page-health";
import { SimulatorClient } from "./sim-client";

export interface HarnessOptions {
  /** Console errors (and uncaught page errors) a test expects: substrings or RegExps. */
  allowedConsoleErrors: Pattern[];
  /** URLs (substrings or RegExps) whose 5xx responses a test expects, e.g. an error-state test. */
  allowedServerErrors: Pattern[];
  /** "fail" (default): problems fail the test; "report": only attach them; "off": do not watch. */
  pageHealth: "fail" | "report" | "off";
}

export interface HarnessTestFixtures {
  /** Collected console errors, page errors and 4xx/5xx responses of this test's browser context. */
  pageHealthMonitor: PageHealthMonitor;
  /** This test's X-Forwarded-For address (rate limits are per client IP). */
  clientIp: string;
  /** A collision-free email (per test, worker and run) on the E2E domain. */
  uniqueEmail: (role: AccountRole) => string;
  /** Credentials and a display name for a new account (register it through flows/auth.ts). */
  newAccount: (role: AccountRole) => TestAccount;
}

export interface HarnessWorkerFixtures {
  /** forge_e2e helper (refuses any other database). */
  db: E2EDatabase;
  /** Razorpay simulator client (state is shared by all workers: always filter by your order or email). */
  sim: SimulatorClient;
}

export const test = base.extend<HarnessOptions & HarnessTestFixtures, HarnessWorkerFixtures>({
  allowedConsoleErrors: [[], { option: true }],
  allowedServerErrors: [[], { option: true }],
  pageHealth: ["fail", { option: true }],

  clientIp: async ({}, provide, testInfo) => {
    await provide(clientIpFor(testInfo));
  },

  // Every request of the page and of the `request` fixture carries this test's client address.
  extraHTTPHeaders: async ({ extraHTTPHeaders, clientIp }, provide) => {
    await provide({ ...(extraHTTPHeaders ?? {}), "X-Forwarded-For": clientIp });
  },

  pageHealthMonitor: async ({ baseURL }, provide) => {
    await provide(new PageHealthMonitor([baseURL, SIM_URL]));
  },

  // Watches every page of the test's context; the check runs after the pages are closed.
  context: async ({ context, pageHealthMonitor, pageHealth, allowedConsoleErrors, allowedServerErrors }, provide, testInfo) => {
    if (pageHealth !== "off") pageHealthMonitor.watchContext(context);
    await provide(context);
    if (pageHealth === "off") return;
    const report = pageHealthMonitor.report();
    const total = report.consoleErrors.length + report.pageErrors.length + report.serverErrors.length + report.clientErrors.length;
    if (total > 0) {
      await testInfo.attach("page-health.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" });
    }
    for (const problem of report.clientErrors) testInfo.annotations.push({ type: "http-4xx", description: problem.message });
    const failures = pageHealthMonitor.failures({ consoleErrors: allowedConsoleErrors, serverErrors: allowedServerErrors });
    if (pageHealth === "fail" && failures.length > 0) {
      throw new Error(
        `Page health check failed (${failures.length} problem(s)). Fix them, or allow expected ones with test.use({ allowedConsoleErrors: [...] }) / { allowedServerErrors: [...] }:\n${formatProblems(failures)}`,
      );
    }
  },

  uniqueEmail: async ({}, provide, testInfo) => {
    await provide((role: AccountRole) => uniqueEmail(role, testInfo));
  },

  newAccount: async ({}, provide, testInfo) => {
    await provide((role: AccountRole) => newAccount(role, testInfo));
  },

  db: [
    async ({}, provide) => {
      const db = new E2EDatabase();
      try {
        await provide(db);
      } finally {
        await db.close();
      }
    },
    { scope: "worker" },
  ],

  sim: [
    async ({}, provide) => {
      await provide(new SimulatorClient());
    },
    { scope: "worker" },
  ],
});

export { expect };
export type { AccountRole, TestAccount };
