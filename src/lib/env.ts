import "server-only";
import { z } from "zod";
import { describeDatabaseTarget } from "@/server/db/target";
import { ProductionSafetyError } from "@/server/errors";

/**
 * Server environment, validated with Zod.
 *
 * Rules:
 * - Never read `process.env` directly elsewhere in the app; call `env()`.
 * - Parsing is lazy (first call), so importing a module never needs secrets.
 *   That keeps `next build` independent of runtime configuration.
 * - Validation errors list variable NAMES only, never values.
 * - `instrumentation.ts` calls `validateEnv()` at server start (fail fast).
 */

/** Default sender: `FORGE <no-reply@<APP_URL host>>`, so no host is hard-coded. */
export function defaultEmailFrom(appUrl: string): string {
  return `FORGE <no-reply@${new URL(appUrl).hostname}>`;
}

function hasMongoScheme(value: string): boolean {
  return value.startsWith("mongodb://") || value.startsWith("mongodb+srv://");
}

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

    // Core
    APP_URL: z.url(),
    MONGODB_URI: z.string().min(1).refine(hasMongoScheme, "must start with mongodb:// or mongodb+srv://"),
    MONGODB_DB_NAME: z.string().min(1).optional(),
    BETTER_AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
    CRON_SECRET: z.string().min(24, "must be at least 24 characters").optional(),

    // Email
    /**
     * `none`: FORGE sends no email; verification and password resets use the
     * in-app alternatives (docs/ARCHITECTURE.md §19). The default in production.
     * `outbox` (the default elsewhere) keeps messages in the database for
     * /dev/outbox; `resend` and `smtp` deliver them.
     */
    EMAIL_TRANSPORT: z.enum(["none", "outbox", "resend", "smtp"]).optional(),
    /** Defaults to `FORGE <no-reply@<APP_URL host>>` (see `defaultEmailFrom`). */
    EMAIL_FROM: z.string().min(3).optional(),
    SUPPORT_EMAIL: z.email().optional(),
    RESEND_API_KEY: z.string().min(1).optional(),
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().positive().optional(),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASSWORD: z.string().min(1).optional(),
    SMTP_SECURE: z.stringbool().optional(),

    // File storage. `local` (the default) keeps files on this server's disk in
    // LOCAL_STORAGE_DIR; on hosts with an ephemeral disk they are lost on every
    // redeploy or restart (docs/DEPLOY-TELOSFORGE.md §4).
    STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
    LOCAL_STORAGE_DIR: z.string().min(1).default(".data/uploads"),
    S3_ENDPOINT: z.url().optional(),
    S3_BUCKET: z.string().min(1).optional(),
    S3_ACCESS_KEY: z.string().min(1).optional(),
    S3_SECRET_KEY: z.string().min(1).optional(),
    S3_REGION: z.string().min(1).default("auto"),
    S3_PUBLIC_URL: z.url().optional(),
    S3_FORCE_PATH_STYLE: z.stringbool().optional(),

    // Payments (all three or none; payments are disabled when absent)
    RAZORPAY_KEY_ID: z.string().min(1).optional(),
    RAZORPAY_KEY_SECRET: z.string().min(1).optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().min(1).optional(),
    /**
     * Live mode (§21): with live keys (rzp_live_) new checkouts open only when
     * this is true, in a real production deployment. Set it after the domain,
     * merchant activation and the webhook are confirmed. Live keys are ignored
     * by every other process (development, tests, local production builds), so
     * no real payment can start outside production.
     */
    RAZORPAY_LIVE_CHECKOUT_ENABLED: z.stringbool().default(false),
    /**
     * Test mode in production (§21, owner decision 2026-12-18): true lets a
     * real production deployment use Razorpay test keys (rzp_test_), so the
     * payment flow can be tried on the live site with Razorpay's test cards
     * and UPI ids before live keys exist. While it is on, anyone can get a
     * membership with a test payment (no money moves), so it is off by default.
     * No effect with live keys: test payments never count next to them.
     */
    RAZORPAY_TEST_MODE_IN_PRODUCTION: z.stringbool().default(false),
    // Test-harness overrides (Playwright Razorpay simulator). Refused in real
    // production and with live keys; see docs/ARCHITECTURE.md §21.
    RAZORPAY_API_BASE_URL: z.url({ protocol: /^https?$/ }).optional(),
    RAZORPAY_CHECKOUT_URL: z.url({ protocol: /^https?$/ }).optional(),

    // Demo environment
    DEMO_SEED: z.coerce.number().int().default(20261211),
    DEMO_SHOWCASE_PASSWORD: z.string().min(12, "must be at least 12 characters").optional(),

    // Operations
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    /**
     * Name of a request header that carries the visitor's IP address, set by
     * the hosting platform itself on every request (DigitalOcean App Platform:
     * `do-connecting-ip`). When set, rate limits and Better Auth read only this
     * header and ignore X-Forwarded-For. Unset: the right-most valid
     * X-Forwarded-For entry, then X-Real-IP. Only safe behind a platform that
     * overwrites the header; otherwise a visitor could choose their own IP.
     */
    CLIENT_IP_HEADER: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/, "must be an HTTP header name, for example do-connecting-ip")
      .transform((name) => name.toLowerCase())
      .optional(),
    /**
     * ONLY for running a production build on a developer machine (for example
     * the Playwright suite against the standalone server). Allows the dev email
     * outbox, http APP_URL and the Razorpay simulator in production, and skips
     * the database marker check. Never set it in a real deployment.
     */
    FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: z.stringbool().default(false),
  })
  .superRefine((value, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });

    // Razorpay: all-or-none, and a recognisable key id.
    const razorpay = [value.RAZORPAY_KEY_ID, value.RAZORPAY_KEY_SECRET, value.RAZORPAY_WEBHOOK_SECRET];
    const razorpaySet = razorpay.filter(Boolean).length;
    if (razorpaySet > 0 && razorpaySet < 3) {
      issue(
        "RAZORPAY_KEY_ID",
        "set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET together, or none of them",
      );
    }
    if (value.RAZORPAY_KEY_ID && !/^rzp_(test|live)_/.test(value.RAZORPAY_KEY_ID)) {
      issue("RAZORPAY_KEY_ID", "must start with rzp_test_ or rzp_live_");
    }
    // The Razorpay endpoint overrides exist only for the local Playwright
    // simulator: never in a real production process, never with live keys.
    for (const name of ["RAZORPAY_API_BASE_URL", "RAZORPAY_CHECKOUT_URL"] as const) {
      if (!value[name]) continue;
      if (value.NODE_ENV === "production" && !value.FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION) {
        issue(name, "must not be set in production (test-harness override only)");
      }
      if (value.RAZORPAY_KEY_ID?.startsWith("rzp_live_")) {
        issue(name, "can only be used with test keys (rzp_test_)");
      }
    }

    // Email transport requirements.
    if (value.EMAIL_TRANSPORT === "resend" && !value.RESEND_API_KEY) {
      issue("RESEND_API_KEY", "required when EMAIL_TRANSPORT=resend");
    }
    if (value.EMAIL_TRANSPORT === "smtp") {
      if (!value.SMTP_HOST) issue("SMTP_HOST", "required when EMAIL_TRANSPORT=smtp");
      if (!value.SMTP_PORT) issue("SMTP_PORT", "required when EMAIL_TRANSPORT=smtp");
    }

    // Storage requirements.
    if (value.STORAGE_DRIVER === "s3") {
      if (!value.S3_BUCKET) issue("S3_BUCKET", "required when STORAGE_DRIVER=s3");
      if (!value.S3_ACCESS_KEY) issue("S3_ACCESS_KEY", "required when STORAGE_DRIVER=s3");
      if (!value.S3_SECRET_KEY) issue("S3_SECRET_KEY", "required when STORAGE_DRIVER=s3");
    }

    // Production hardening. Email and S3 are optional: without them FORGE
    // sends no email and keeps files on local disk.
    if (value.NODE_ENV === "production" && !value.FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION) {
      if (value.EMAIL_TRANSPORT === "outbox") {
        issue("EMAIL_TRANSPORT", "must be none, resend or smtp in production (outbox is for development)");
      }
      if (!value.APP_URL.startsWith("https://")) {
        issue("APP_URL", "must use https in production");
      }
      if (!value.CRON_SECRET) {
        issue("CRON_SECRET", "required in production");
      }
      // A string the driver can't read gets its own message: it names no
      // database only because it is malformed, so MONGODB_DB_NAME would not fix
      // it. One that is not a MongoDB URI at all already has the scheme message.
      if (!isReadableMongoUri(value.MONGODB_URI)) {
        if (hasMongoScheme(value.MONGODB_URI)) {
          issue(
            "MONGODB_URI",
            "is not a valid connection string (if the user name or password contains @ : / ? # [ or ], percent-encode those characters, for example @ as %40)",
          );
        }
      } else if (!value.MONGODB_DB_NAME && !uriNamesDatabase(value.MONGODB_URI)) {
        // Without a database name the driver silently uses "test" (§28).
        issue("MONGODB_DB_NAME", "required in production unless MONGODB_URI names the database");
      }
      // Public images are served from S3_PUBLIC_URL, and the page CSP allows only that origin for them (§28).
      if (value.STORAGE_DRIVER === "s3" && !value.S3_PUBLIC_URL) {
        issue("S3_PUBLIC_URL", "required in production with STORAGE_DRIVER=s3");
      } else if (value.S3_PUBLIC_URL && !value.S3_PUBLIC_URL.startsWith("https://")) {
        issue("S3_PUBLIC_URL", "must use https in production");
      }
    }
  })
  .transform((value) => ({
    ...value,
    EMAIL_TRANSPORT: value.EMAIL_TRANSPORT ?? defaultEmailTransport(value),
    EMAIL_FROM: value.EMAIL_FROM ?? defaultEmailFrom(value.APP_URL),
  }));

/** Unset EMAIL_TRANSPORT: no email in a real production deployment, the development outbox everywhere else. */
function defaultEmailTransport(value: { NODE_ENV: string; FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: boolean }): "none" | "outbox" {
  return value.NODE_ENV === "production" && !value.FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION ? "none" : "outbox";
}

/**
 * True when a connection string names a database: `mongodb[+srv]://hosts/<name>[?options]`.
 * Read the way the MongoDB driver reads it (`describeDatabaseTarget`): surrounding
 * whitespace is ignored, and the hosts end at the first "/", "?" or "@", so a "/"
 * inside an option value names nothing. A malformed string names no database.
 */
export function uriNamesDatabase(uri: string): boolean {
  try {
    return describeDatabaseTarget(uri).database !== null;
  } catch (error) {
    if (error instanceof ProductionSafetyError) return false;
    throw error;
  }
}

/**
 * False for a connection string `describeDatabaseTarget` refuses as malformed,
 * for example a password with an unescaped "@": the driver refuses it too.
 */
function isReadableMongoUri(uri: string): boolean {
  try {
    describeDatabaseTarget(uri);
    return true;
  } catch (error) {
    if (error instanceof ProductionSafetyError) return false;
    throw error;
  }
}

export type ServerEnv = z.infer<typeof schema>;

export class EnvValidationError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "EnvValidationError";
    this.problems = problems;
  }
}

/** Parse an env-like record. Empty strings are treated as unset. */
export function parseEnv(source: Record<string, string | undefined>): ServerEnv {
  const cleaned: Record<string, string | undefined> = {};
  for (const [key, raw] of Object.entries(source)) {
    cleaned[key] = typeof raw === "string" && raw.trim() === "" ? undefined : raw;
  }
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    // Variable names and rule descriptions only; values are never included.
    const problems = result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new EnvValidationError(problems);
  }
  return result.data;
}

let cached: ServerEnv | null = null;

/** Validated server environment (parsed once, on first use). */
export function env(): ServerEnv {
  if (!cached) cached = parseEnv(process.env);
  return cached;
}

/** For tests that change process.env between cases. */
export function resetEnvCache(): void {
  cached = null;
}

/** Called from instrumentation.ts at server start. Throws on invalid config. */
export function validateEnv(): ServerEnv {
  resetEnvCache();
  return env();
}

/**
 * Whether FORGE sends email (EMAIL_TRANSPORT is not `none`). When it does not,
 * email verification is not required and password resets go through the
 * FORGE team (docs/ARCHITECTURE.md §19).
 */
export function isEmailDeliveryEnabled(): boolean {
  return env().EMAIL_TRANSPORT !== "none";
}

export function isProduction(): boolean {
  return env().NODE_ENV === "production";
}

export type RazorpayMode = "test" | "live";

export const RAZORPAY_DEFAULT_API_BASE_URL = "https://api.razorpay.com";
export const RAZORPAY_DEFAULT_CHECKOUT_URL = "https://checkout.razorpay.com/v1/checkout.js";

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  mode: RazorpayMode;
  /** REST base URL without a trailing slash; the real API unless the test simulator is configured. */
  apiBaseUrl: string;
  /** Checkout script URL loaded by the browser. */
  checkoutUrl: string;
  /**
   * Whether NEW checkouts (orders) may be created. Always true with test keys;
   * with live keys only when RAZORPAY_LIVE_CHECKOUT_ENABLED is true. Verifying
   * existing payments and processing webhooks do not depend on it.
   */
  checkoutOpen: boolean;
}

/**
 * Why payments are or are not available in this process:
 * - "not-configured": no keys;
 * - "live-keys-ignored": live keys outside a real production deployment
 *   (development, tests, local production builds never use live keys);
 * - "test-keys-ignored": test keys in a real production deployment without
 *   RAZORPAY_TEST_MODE_IN_PRODUCTION (production uses live keys only, so a
 *   test card can never buy real access there);
 * - "checkout-closed": live keys in production, RAZORPAY_LIVE_CHECKOUT_ENABLED not set;
 * - "ready": checkout can open.
 */
export type RazorpayState = "not-configured" | "live-keys-ignored" | "test-keys-ignored" | "checkout-closed" | "ready";

/** A real production deployment (not a local production build used for testing). */
export function isRealProductionEnv(e: ServerEnv): boolean {
  return e.NODE_ENV === "production" && !e.FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION;
}

/**
 * Whether this process may use Razorpay test keys: always outside a real
 * production deployment; in one, only with RAZORPAY_TEST_MODE_IN_PRODUCTION.
 * Shared by `razorpayStateFor` and `currentPaymentEnvironment`, so checkout and
 * access always agree.
 */
export function testKeysAllowedFor(e: ServerEnv): boolean {
  return !isRealProductionEnv(e) || e.RAZORPAY_TEST_MODE_IN_PRODUCTION;
}

function hasRazorpayKeys(e: ServerEnv): boolean {
  return Boolean(e.RAZORPAY_KEY_ID && e.RAZORPAY_KEY_SECRET && e.RAZORPAY_WEBHOOK_SECRET);
}

/** Pure form of `razorpayState()` for a parsed environment. */
export function razorpayStateFor(e: ServerEnv): RazorpayState {
  if (!hasRazorpayKeys(e)) return "not-configured";
  const live = e.RAZORPAY_KEY_ID?.startsWith("rzp_live_") ?? false;
  if (!live) return testKeysAllowedFor(e) ? "ready" : "test-keys-ignored";
  if (!isRealProductionEnv(e)) return "live-keys-ignored";
  return e.RAZORPAY_LIVE_CHECKOUT_ENABLED ? "ready" : "checkout-closed";
}

/**
 * Razorpay endpoints this process talks to: the real API and checkout script
 * unless the local test simulator is configured. Shared by `razorpayConfigFor`
 * and the Content-Security-Policy (src/server/security/csp.ts), so the policy
 * always allows exactly the endpoints the checkout uses.
 */
export function razorpayEndpointsFor(e: ServerEnv): Pick<RazorpayConfig, "apiBaseUrl" | "checkoutUrl"> {
  return {
    apiBaseUrl: (e.RAZORPAY_API_BASE_URL ?? RAZORPAY_DEFAULT_API_BASE_URL).replace(/\/+$/, ""),
    checkoutUrl: e.RAZORPAY_CHECKOUT_URL ?? RAZORPAY_DEFAULT_CHECKOUT_URL,
  };
}

/** Pure form of `razorpayConfig()` for a parsed environment. */
export function razorpayConfigFor(e: ServerEnv): RazorpayConfig | null {
  const state = razorpayStateFor(e);
  if (state === "not-configured" || state === "live-keys-ignored" || state === "test-keys-ignored") return null;
  if (!e.RAZORPAY_KEY_ID || !e.RAZORPAY_KEY_SECRET || !e.RAZORPAY_WEBHOOK_SECRET) return null;
  return {
    keyId: e.RAZORPAY_KEY_ID,
    keySecret: e.RAZORPAY_KEY_SECRET,
    webhookSecret: e.RAZORPAY_WEBHOOK_SECRET,
    mode: e.RAZORPAY_KEY_ID.startsWith("rzp_live_") ? "live" : "test",
    ...razorpayEndpointsFor(e),
    checkoutOpen: state === "ready",
  };
}

/** Why payments are or are not available in this process (no secrets). */
export function razorpayState(): RazorpayState {
  return razorpayStateFor(env());
}

/**
 * Razorpay credentials for verifying payments and webhooks, or null when this
 * process must not use Razorpay (no keys, or live keys outside production).
 */
export function razorpayConfig(): RazorpayConfig | null {
  return razorpayConfigFor(env());
}

/**
 * True when NEW checkouts may start (§21). Every order-creating path and every
 * purchase button checks this; false shows "Checkout is not open yet".
 */
export function isPaymentsConfigured(): boolean {
  return razorpayConfig()?.checkoutOpen === true;
}

/** Absolute URL for an app path, based on APP_URL. */
export function absoluteUrl(path = "/"): string {
  return new URL(path, env().APP_URL).toString();
}
