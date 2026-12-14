// What: Playwright global setup: a fresh forge_e2e database (reset through the production-data guards, db:init, a fixture super admin), empty E2E uploads, and a reset, configured Razorpay simulator.
// Inputs: E2E_SKIP_RESET=1 keeps the database and uploads; E2E_RUN_ID (optional, generated otherwise); the simulator started by the webServer config. Never reads .env files.
// Outputs: progress lines; throws a clear error (and stops the run) when MongoDB or the simulator is not reachable, or a guard refuses the target.
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import type { FullConfig } from "@playwright/test";
import { newRunId } from "./support/accounts";
import { E2E_SUPER_ADMIN, E2E_UPLOADS_DIR, SIM_DEFAULT_WEBHOOK_URL, SIM_URL } from "./support/constants";
import { e2eProcessEnv } from "./support/env";
import { assertE2eMongoReachable, findProjectRoot, runTsxScript } from "./support/project";
import { SimulatorClient } from "./support/sim-client";

function say(line: string): void {
  process.stdout.write(`[e2e:setup] ${line}\n`);
}

/** Removes and recreates <root>/.data/e2e-uploads (and nothing else). */
async function clearUploads(root: string): Promise<void> {
  const dir = path.resolve(root, E2E_UPLOADS_DIR);
  const expected = path.join(path.resolve(root), ".data", "e2e-uploads");
  if (dir !== expected) throw new Error(`Refusing to clear ${dir}: the E2E uploads directory must be ${expected}.`);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
}

/**
 * Drops forge_e2e (reset-db.ts: guardScriptTarget, markLocalDevelopmentDatabase,
 * assertSafeForDestructiveOperation), then runs db:init and bootstrap-admin
 * with the same explicit environment. Each step is a separate tsx process.
 */
async function resetDatabase(root: string): Promise<void> {
  await assertE2eMongoReachable();
  const env = e2eProcessEnv(process.env);
  await runTsxScript({ root, script: "tests/e2e/support/reset-db.ts", env, label: "reset-db" });
  await runTsxScript({ root, script: "scripts/db-init.ts", env, label: "db-init" });
  await runTsxScript({
    root,
    script: "scripts/bootstrap-admin.ts",
    args: ["--email", E2E_SUPER_ADMIN.email, "--name", E2E_SUPER_ADMIN.fullName],
    env: e2eProcessEnv(process.env, { ADMIN_BOOTSTRAP_PASSWORD: E2E_SUPER_ADMIN.password }),
    label: "bootstrap-admin",
  });
}

async function prepareSimulator(): Promise<void> {
  const sim = new SimulatorClient(SIM_URL);
  if (!(await sim.health())) {
    throw new Error(
      `The Razorpay simulator is not answering on ${SIM_URL}/health. It is started by playwright.config.ts (webServer); with E2E_REUSE_SERVER=1 start it yourself: pnpm exec tsx tests/e2e/razorpay-sim/server.ts`,
    );
  }
  await sim.reset();
  await sim.configure({
    webhookUrl: SIM_DEFAULT_WEBHOOK_URL,
    webhookMode: "immediate",
    duplicateDeliveries: 1,
    webhookDelayMs: 0,
    autoCapture: true,
  });
  say(`Razorpay simulator reset; webhooks go to ${SIM_DEFAULT_WEBHOOK_URL}`);
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  const root = findProjectRoot(config.configFile ? path.dirname(config.configFile) : config.rootDir);
  // Workers inherit this: unique emails and client IPs per run (support/accounts.ts).
  process.env.E2E_RUN_ID ||= newRunId();
  say(`run ${process.env.E2E_RUN_ID}`);

  if (process.env.E2E_SKIP_RESET === "1") {
    say("E2E_SKIP_RESET=1: keeping the forge_e2e data and uploads from the previous run");
  } else {
    const started = Date.now();
    await resetDatabase(root);
    await clearUploads(root);
    say(`forge_e2e reset, initialised and bootstrapped (super admin ${E2E_SUPER_ADMIN.email}) in ${Date.now() - started} ms`);
    if (process.env.E2E_REUSE_SERVER === "1") {
      say("E2E_REUSE_SERVER=1: a reused app server keeps its in-memory caches (platform settings up to 60 s) across this reset");
    }
  }

  await prepareSimulator();
}
