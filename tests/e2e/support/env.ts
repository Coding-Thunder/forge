// What: the hermetic environment for the E2E app server (the standalone server via scripts/start.mjs) and the scripts the global setup runs: EVERY key of the src/lib/env.ts schema is set explicitly.
// Inputs: optional per-call overrides; from the parent environment only the allow-listed system variables (PATH, HOME, locale, temp dirs).
// Outputs: E2E_APP_ENV (the app's variables), e2eProcessEnv() (a complete child-process environment), e2eTargetProblem() (the E2E database check).
import type { ServerEnv } from "@/lib/env";
import {
  E2E_APP_URL,
  E2E_BETTER_AUTH_SECRET,
  E2E_CRON_SECRET,
  E2E_DB_NAME,
  E2E_MONGODB_URI,
  E2E_RAZORPAY_KEY_ID,
  E2E_RAZORPAY_KEY_SECRET,
  E2E_RAZORPAY_WEBHOOK_SECRET,
  E2E_UPLOADS_DIR,
  SIM_URL,
} from "./constants";

/**
 * Why every key is listed:
 *
 * scripts/start.mjs (like `next start`) loads `.env.production.local`,
 * `.env.local`, `.env.production` and `.env` from the project root, and the
 * standalone server loads the `.env` copied into .next/standalone
 * (node_modules/@next/env, `loadEnvConfig` → `processEnv`), but a
 * value from a file is applied only when the key is `undefined` in the
 * environment the process started with. A key that is present wins, and that
 * includes the empty string (`typeof "" !== "undefined"`; `replaceProcessEnv`
 * deletes and re-adds "" keys, and `expand` keeps the process value).
 * src/lib/env.ts `parseEnv()` treats "" as unset. So:
 *
 * - keys the E2E run needs get fixture values (the E2E database, fixture
 *   secrets, the outbox, local storage, the Razorpay simulator);
 * - every other key is "": unset for the app, and a developer's `.env.local`
 *   (S3, SMTP, Resend, a dev MONGODB_DB_NAME that would redirect the server to
 *   the dev database, ...) can never leak into the E2E server.
 *
 * `satisfies Record<keyof ServerEnv, string>` makes `tsc` fail when the schema
 * gains a key that is not listed here; tests/unit/e2e-harness/e2e-env.test.ts
 * fails at runtime as well.
 */
export const E2E_APP_ENV = {
  NODE_ENV: "production",
  FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: "true",

  APP_URL: E2E_APP_URL,
  MONGODB_URI: E2E_MONGODB_URI,
  // Critical: without it a MONGODB_DB_NAME from .env.local would override the
  // database named in the URI and point the server at the dev database.
  MONGODB_DB_NAME: E2E_DB_NAME,
  BETTER_AUTH_SECRET: E2E_BETTER_AUTH_SECRET,
  CRON_SECRET: E2E_CRON_SECRET,

  EMAIL_TRANSPORT: "outbox",
  EMAIL_FROM: "",
  SUPPORT_EMAIL: "",
  RESEND_API_KEY: "",
  SMTP_HOST: "",
  SMTP_PORT: "",
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  SMTP_SECURE: "",

  STORAGE_DRIVER: "local",
  LOCAL_STORAGE_DIR: E2E_UPLOADS_DIR,
  S3_ENDPOINT: "",
  S3_BUCKET: "",
  S3_ACCESS_KEY: "",
  S3_SECRET_KEY: "",
  S3_REGION: "",
  S3_PUBLIC_URL: "",
  S3_FORCE_PATH_STYLE: "",

  RAZORPAY_KEY_ID: E2E_RAZORPAY_KEY_ID,
  RAZORPAY_KEY_SECRET: E2E_RAZORPAY_KEY_SECRET,
  RAZORPAY_WEBHOOK_SECRET: E2E_RAZORPAY_WEBHOOK_SECRET,
  RAZORPAY_LIVE_CHECKOUT_ENABLED: "",
  RAZORPAY_TEST_MODE_IN_PRODUCTION: "",
  RAZORPAY_API_BASE_URL: SIM_URL,
  RAZORPAY_CHECKOUT_URL: `${SIM_URL}/v1/checkout.js`,

  DEMO_SEED: "",
  DEMO_SHOWCASE_PASSWORD: "",
  LOG_LEVEL: "",
  // Unset: the harness gives every test its own X-Forwarded-For address.
  CLIENT_IP_HEADER: "",
} as const satisfies Record<keyof ServerEnv, string>;

export type E2eAppEnvKey = keyof typeof E2E_APP_ENV;

/** Names of every variable the E2E environment sets (the full src/lib/env.ts schema). */
export const E2E_ENV_KEYS = Object.keys(E2E_APP_ENV) as E2eAppEnvKey[];

/**
 * System variables a child process may inherit. Everything else from the
 * parent shell (NODE_OPTIONS, npm_* variables, exported app variables, ...)
 * is dropped.
 */
export const INHERITED_SYSTEM_VARIABLES = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TMPDIR",
  "TMP",
  "TEMP",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TERM",
  // Windows equivalents (harmless elsewhere).
  "SYSTEMROOT",
  "COMSPEC",
  "PATHEXT",
  "WINDIR",
  "APPDATA",
  "LOCALAPPDATA",
] as const;

/** A child-process environment: plain strings, NODE_ENV always "production" (assignable to NodeJS.ProcessEnv). */
export type E2eChildEnv = Record<string, string> & { NODE_ENV: "production" };

/**
 * A complete environment for a child process of the harness (scripts/start.mjs,
 * reset-db.ts, db-init.ts, bootstrap-admin.ts): allow-listed system variables,
 * telemetry off, then every app variable from E2E_APP_ENV, then `extra`
 * (for example ADMIN_BOOTSTRAP_PASSWORD for the bootstrap script).
 */
export function e2eProcessEnv(
  parent: Record<string, string | undefined> = process.env,
  extra: Record<string, string> = {},
): E2eChildEnv {
  const inherited: Record<string, string> = {};
  for (const name of INHERITED_SYSTEM_VARIABLES) {
    const value = parent[name];
    if (typeof value === "string") inherited[name] = value;
  }
  const result: E2eChildEnv = {
    ...inherited,
    NEXT_TELEMETRY_DISABLED: "1",
    ...E2E_APP_ENV,
    ...extra,
    // The standalone server runs the production build; nothing may change that.
    NODE_ENV: E2E_APP_ENV.NODE_ENV,
  };
  const problem = e2eTargetProblem(result.MONGODB_URI, result.MONGODB_DB_NAME);
  if (problem) throw new Error(`e2eProcessEnv: ${problem}`);
  return result;
}

/**
 * Null when `uri` + `databaseName` are exactly the E2E database, otherwise a
 * reason (names no credentials). Every harness entry point that can reach
 * MongoDB checks this first.
 */
export function e2eTargetProblem(uri: string | undefined, databaseName: string | undefined): string | null {
  if (uri !== E2E_MONGODB_URI) {
    return `MONGODB_URI must be exactly ${E2E_MONGODB_URI} (the E2E database on the local dev MongoDB); refusing any other target.`;
  }
  if (databaseName !== E2E_DB_NAME) {
    return `MONGODB_DB_NAME must be exactly "${E2E_DB_NAME}"; refusing any other database.`;
  }
  return null;
}
