// What: fixed, test-only values shared by the E2E harness (Playwright config, global setup, fixtures, scripts) and the Razorpay simulator.
// Inputs: none. Nothing here is read from the environment: the E2E target and every fixture secret are hard-coded on purpose.
// Outputs: the E2E database URI, app and simulator addresses, obviously fake fixture credentials, the fixture super admin.

/**
 * The ONLY database the E2E harness may touch (docs/ARCHITECTURE.md §25, §27):
 * `forge_e2e` on the local development replica set started by `pnpm db:dev`.
 * Never the development database `forge`, never port 27017, never a remote host.
 */
export const E2E_MONGODB_URI = "mongodb://127.0.0.1:27018/forge_e2e?replicaSet=rs0";
export const E2E_DB_NAME = "forge_e2e";

/** The app under test (the standalone server, scripts/start.mjs, on loopback only). */
export const E2E_APP_HOST = "127.0.0.1";
export const E2E_APP_PORT = 3200;
export const E2E_APP_URL = `http://${E2E_APP_HOST}:${E2E_APP_PORT}`;

/** The Razorpay simulator (tests/e2e/razorpay-sim), loopback only. */
export const SIM_HOST = "127.0.0.1";
export const SIM_DEFAULT_PORT = 4010;
export const SIM_URL = `http://${SIM_HOST}:${SIM_DEFAULT_PORT}`;
export const SIM_DEFAULT_WEBHOOK_URL = `${E2E_APP_URL}/api/webhooks/razorpay`;
export const SIM_ACCOUNT_ID = "acc_SimE2E0000001";

/**
 * Razorpay fixture credentials. Obviously fake, test mode only (`rzp_test_`).
 * The simulator refuses any other key id; no real Razorpay key ever belongs here.
 */
export const E2E_RAZORPAY_KEY_ID = "rzp_test_FORGEe2e000001";
export const E2E_RAZORPAY_KEY_SECRET = "forge_e2e_fixture_key_secret_not_real_0001";
export const E2E_RAZORPAY_WEBHOOK_SECRET = "forge_e2e_fixture_webhook_secret_not_real_0001";

/** App secrets for the E2E server only (never valid anywhere else). */
export const E2E_BETTER_AUTH_SECRET = "forge-e2e-fixture-auth-secret-not-for-production-0001";
export const E2E_CRON_SECRET = "forge-e2e-fixture-cron-secret-0001";

/**
 * Every account the harness creates uses this domain. `.test` is reserved for
 * testing (RFC 2606) and, unlike `.invalid`, is NOT skipped by
 * `isUndeliverableAddress()` in src/server/email/index.ts, so the `outbox`
 * transport records each email with its body (verification links included).
 */
export const E2E_EMAIL_DOMAIN = "e2e.forge.test";

/** Created by the global setup through scripts/bootstrap-admin.ts. */
export const E2E_SUPER_ADMIN = {
  email: `e2e-super-admin@${E2E_EMAIL_DOMAIN}`,
  fullName: "E2E Super Admin",
  password: "forge-e2e-admin-fixture-password-0001",
} as const;

/**
 * The DEMO_SHOWCASE_PASSWORD override the demo-safety spec gives
 * `scripts/demo.ts seed` (at least 12 characters), so it can sign in to a
 * showcase account through the ordinary sign-in form. Without it the seed
 * derives the sample password from BETTER_AUTH_SECRET, like the server
 * (showcase-sign-in.spec.ts). A fixture like the others: it never protects
 * anything real.
 */
export const E2E_DEMO_SHOWCASE_PASSWORD = "forge-e2e-showcase-fixture-0001";

/** The showcase accounts the demo seed creates (src/server/seed/build/assemble.ts SHOWCASE_EMAILS). */
export const E2E_SHOWCASE_EMAILS = {
  FREELANCER: "showcase.freelancer@demo.forge.invalid",
  CLIENT: "showcase.client@demo.forge.invalid",
} as const;

/** Local upload storage for the E2E server, relative to the project root (cleared by the global setup). */
export const E2E_UPLOADS_DIR = ".data/e2e-uploads";

/** True for addresses the harness creates (used to recognise E2E-only data in forge_e2e). */
export function isE2eAccountEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith(`@${E2E_EMAIL_DOMAIN}`);
}
