import { mkdirSync } from "node:fs";
import path from "node:path";
import { afterEach, inject, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { clearCache } from "@/server/cache";
import { describeDatabaseTarget } from "@/server/db/target";
import {
  newTestDatabaseName,
  TEST_APP_URL,
  TEST_BETTER_AUTH_SECRET,
  TEST_CRON_SECRET,
  testDatabaseUri,
} from "../helpers/env";
import { flushAfterTasks, resetNextMocks } from "./next-mocks";

/**
 * Runs before every test file (vitest `setupFiles`), in the same module graph
 * as the test file.
 *
 * - Points the app at a database of its own on the shared test replica set
 *   (`forge_test_<random>`), so files never see each other's data, and
 *   refuses to run unless that database is on a loopback host
 *   (docs/ARCHITECTURE.md §27).
 * - Sets a complete, hermetic test environment: fixed test-only secrets, the
 *   email outbox transport, local file storage in a per-run temp directory,
 *   and no payment, email or storage provider credentials from the shell.
 * - Mocks next/headers, next/navigation, next/cache and the request-scoped
 *   parts of next/server (see ./next-mocks.ts and tests/helpers/next.ts).
 * - After every test: awaits `after()` tasks, resets the Next mocks, the TTL
 *   cache and the env cache (`vi.stubEnv` changes are undone by
 *   `unstubEnvs: true` in vitest.config.ts).
 */

vi.mock("next/headers", async () => (await import("./next-mocks")).nextHeadersModule);
vi.mock("next/navigation", async () => (await import("./next-mocks")).nextNavigationModule);
vi.mock("next/cache", async () => (await import("./next-mocks")).nextCacheModule);
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, ...(await import("./next-mocks")).nextServerOverrides };
});

const dbName = newTestDatabaseName();
const mongoUri = testDatabaseUri(inject("mongoBaseUri"), dbName);
if (!describeDatabaseTarget(mongoUri, dbName).loopbackOnly) {
  throw new Error("Test setup refuses to run: MONGODB_URI must point at the local Vitest MongoDB (a loopback host).");
}
const storageDir = path.join(inject("testRunDir"), dbName, "uploads");
mkdirSync(storageDir, { recursive: true });

const testEnv: Record<string, string | undefined> = {
  NODE_ENV: "test",
  APP_URL: TEST_APP_URL,
  MONGODB_URI: mongoUri,
  MONGODB_DB_NAME: dbName,
  BETTER_AUTH_SECRET: TEST_BETTER_AUTH_SECRET,
  CRON_SECRET: TEST_CRON_SECRET,
  EMAIL_TRANSPORT: "outbox",
  EMAIL_FROM: undefined,
  STORAGE_DRIVER: "local",
  LOCAL_STORAGE_DIR: storageDir,
  LOG_LEVEL: process.env.LOG_LEVEL ?? "error",
  // Never inherit real provider credentials or production switches.
  SUPPORT_EMAIL: undefined,
  RESEND_API_KEY: undefined,
  SMTP_HOST: undefined,
  SMTP_PORT: undefined,
  SMTP_USER: undefined,
  SMTP_PASSWORD: undefined,
  SMTP_SECURE: undefined,
  S3_ENDPOINT: undefined,
  S3_BUCKET: undefined,
  S3_ACCESS_KEY: undefined,
  S3_SECRET_KEY: undefined,
  S3_REGION: undefined,
  S3_PUBLIC_URL: undefined,
  S3_FORCE_PATH_STYLE: undefined,
  RAZORPAY_KEY_ID: undefined,
  RAZORPAY_KEY_SECRET: undefined,
  RAZORPAY_WEBHOOK_SECRET: undefined,
  RAZORPAY_LIVE_CHECKOUT_ENABLED: undefined,
  RAZORPAY_TEST_MODE_IN_PRODUCTION: undefined,
  RAZORPAY_API_BASE_URL: undefined,
  RAZORPAY_CHECKOUT_URL: undefined,
  DEMO_SEED: undefined,
  DEMO_SHOWCASE_PASSWORD: undefined,
  FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: undefined,
  CLIENT_IP_HEADER: undefined,
};

const processEnv: Record<string, string | undefined> = process.env;
for (const [key, value] of Object.entries(testEnv)) {
  if (value === undefined) Reflect.deleteProperty(processEnv, key);
  else processEnv[key] = value;
}

resetEnvCache();
clearCache();

afterEach(async () => {
  try {
    await flushAfterTasks();
  } finally {
    resetNextMocks();
    clearCache();
    resetEnvCache();
  }
});
