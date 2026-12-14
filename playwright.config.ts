// What: Playwright configuration for FORGE's E2E suite: desktop (1440x900) and mobile (Pixel 7) projects in the installed Google Chrome, the Razorpay simulator and the app (the standalone production server, scripts/start.mjs) as web servers.
// Inputs: E2E_WORKERS (default 2), E2E_SIM_ONLY=1 (simulator and tests/e2e/harness only, no app), E2E_REUSE_SERVER=1 (reuse running servers), E2E_SKIP_RESET=1 (see global setup), E2E_SERVER_LOGS=1 (pipe server stdout).
// Outputs: list output, an HTML report in playwright-report/, JSON results in test-results/e2e-results.json, traces and screenshots of failures in test-results/e2e-artifacts/.
import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";
import {
  E2E_APP_URL,
  E2E_RAZORPAY_KEY_ID,
  E2E_RAZORPAY_KEY_SECRET,
  E2E_RAZORPAY_WEBHOOK_SECRET,
  SIM_DEFAULT_PORT,
  SIM_DEFAULT_WEBHOOK_URL,
  SIM_URL,
} from "./tests/e2e/support/constants";

type WebServer = Exclude<NonNullable<PlaywrightTestConfig["webServer"]>, unknown[]>;

const simOnly = process.env.E2E_SIM_ONLY === "1";
const reuseExistingServer = process.env.E2E_REUSE_SERVER === "1";
const serverStdout = process.env.E2E_SERVER_LOGS === "1" ? "pipe" : "ignore";
const requestedWorkers = Number.parseInt(process.env.E2E_WORKERS ?? "", 10);
// The machine is shared with other agents (16 GB): two workers unless asked otherwise.
const workers = Number.isInteger(requestedWorkers) && requestedWorkers > 0 ? requestedWorkers : 2;

/** The Razorpay simulator (tests/e2e/razorpay-sim) with the fixture test keys; never real credentials. */
const simulatorServer: WebServer = {
  name: "razorpay-sim",
  command: "pnpm exec tsx tests/e2e/razorpay-sim/server.ts",
  url: `${SIM_URL}/health`,
  env: {
    SIM_PORT: String(SIM_DEFAULT_PORT),
    SIM_KEY_ID: E2E_RAZORPAY_KEY_ID,
    SIM_KEY_SECRET: E2E_RAZORPAY_KEY_SECRET,
    SIM_WEBHOOK_SECRET: E2E_RAZORPAY_WEBHOOK_SECRET,
    SIM_WEBHOOK_URL: SIM_DEFAULT_WEBHOOK_URL,
  },
  reuseExistingServer,
  timeout: 30_000,
  stdout: serverStdout,
  stderr: "pipe",
  gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
};

/**
 * The app: the standalone production server, started the way production
 * starts it (`node scripts/start.mjs -p 3200 -H 127.0.0.1`), from an EXISTING
 * `pnpm build` (start-app.ts refuses a missing or stale .next/standalone and
 * never builds), with the hermetic environment of tests/e2e/support/env.ts.
 * It is a project server of "app-server", so it starts AFTER the global setup
 * has reset forge_e2e.
 */
const appServer: WebServer = {
  name: "forge-app",
  command: "pnpm exec tsx tests/e2e/support/start-app.ts",
  url: `${E2E_APP_URL}/api/health`,
  reuseExistingServer,
  timeout: 120_000,
  stdout: serverStdout,
  stderr: "pipe",
  gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
};

const desktop = { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1440, height: 900 } };
// Playwright 1.66 expects its own Chromium build, which is not installed: every project uses Google Chrome.
const mobile = { ...devices["Pixel 7"], channel: "chrome" };

const specs = simOnly ? /harness[\\/].*\.spec\.ts$/ : /.*\.spec\.ts$/;
const dependencies = simOnly ? [] : ["app-server"];

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: specs,
  outputDir: "./test-results/e2e-artifacts",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
    ["json", { outputFile: "test-results/e2e-results.json" }],
  ],
  use: {
    baseURL: E2E_APP_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  // Started before the global setup (which resets and configures it).
  webServer: [simulatorServer],
  projects: [
    ...(simOnly
      ? []
      : [
          {
            name: "app-server",
            // app.setup.ts checks the app, forge_e2e and the simulator; staff.setup.ts saves the fixture super admin's session.
            testMatch: /(app|staff)\.setup\.ts$/,
            webServer: appServer,
            use: { ...desktop },
          },
        ]),
    { name: "desktop", testMatch: specs, dependencies, use: desktop },
    { name: "mobile", testMatch: specs, dependencies, use: mobile },
  ],
});
