import { afterEach, describe, expect, it, vi } from "vitest";
import { parseEnv, type ServerEnv } from "@/lib/env";
import {
  RAZORPAY_WEBHOOK_EVENTS,
  RAZORPAY_WEBHOOK_PATH,
  formatRazorpayConfiguration,
  razorpayConfigurationFor,
  razorpayKeyModeFor,
} from "@/server/payments/configuration";

/**
 * `pnpm razorpay:check` and the admin "Payment configuration" panel (§21):
 * the state, key mode, webhook secret and webhook URL, read from the
 * environment only. No network call, and never any part of a key.
 */

const SECRET = "unit_config_secret_value_0001";
const WEBHOOK_SECRET = "unit_config_webhook_secret_0001";
const TEST_KEY = "rzp_test_UNITconfig000001";
const LIVE_KEY = "rzp_live_UNITconfig000001";
const WEBHOOK_URL = "https://forge.example/api/webhooks/razorpay";

/** A development process (fixture values only). */
const BASE: Record<string, string> = {
  NODE_ENV: "development",
  APP_URL: "http://localhost:3000",
  MONGODB_URI: "mongodb://127.0.0.1:27018/forge?replicaSet=rs0",
  BETTER_AUTH_SECRET: "forge-test-fixture-secret-not-for-production-48c",
  CRON_SECRET: "forge-test-fixture-cron-secret-0001",
};

/** A real production deployment (not the local production build used for E2E); fixture values only. */
const PRODUCTION: Record<string, string> = {
  NODE_ENV: "production",
  APP_URL: "https://forge.example.test",
  EMAIL_TRANSPORT: "resend",
  RESEND_API_KEY: "re_test_fixture_not_a_key",
  STORAGE_DRIVER: "s3",
  S3_PUBLIC_URL: "https://files.forge.example.test",
  S3_BUCKET: "forge-test-fixture",
  S3_ACCESS_KEY: "fixture-access-key",
  S3_SECRET_KEY: "fixture-secret-key",
};

function envWith(overrides: Record<string, string> = {}): ServerEnv {
  return parseEnv({ ...BASE, ...overrides });
}

function keys(keyId: string): Record<string, string> {
  return { RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("razorpayConfigurationFor", () => {
  it("reports missing keys", () => {
    const summary = razorpayConfigurationFor(envWith(), WEBHOOK_URL);
    expect(summary).toMatchObject({
      state: "not-configured",
      title: "Payments are not configured",
      keyMode: null,
      webhookSecretSet: false,
      webhookUrl: WEBHOOK_URL,
    });
    expect(summary.nextStep).toContain("RAZORPAY_KEY_ID");
  });

  it("reports test keys as ready, with the webhook URL and the events to enable", () => {
    const summary = razorpayConfigurationFor(envWith(keys(TEST_KEY)), WEBHOOK_URL);
    expect(summary).toMatchObject({ state: "ready", keyMode: "test", webhookSecretSet: true, nextStep: null });
    expect(summary.webhookEvents).toEqual(RAZORPAY_WEBHOOK_EVENTS);
    expect(summary.webhookEvents).toEqual(["payment.authorized", "payment.captured", "payment.failed", "order.paid", "refund.processed"]);
  });

  it("reports live keys outside production as ignored", () => {
    const summary = razorpayConfigurationFor(envWith(keys(LIVE_KEY)), WEBHOOK_URL);
    expect(summary).toMatchObject({ state: "live-keys-ignored", keyMode: "live" });
  });

  it("keeps live checkout closed in production until RAZORPAY_LIVE_CHECKOUT_ENABLED is true", () => {
    const closed = razorpayConfigurationFor(envWith({ ...PRODUCTION, ...keys(LIVE_KEY) }), WEBHOOK_URL);
    expect(closed).toMatchObject({ state: "checkout-closed", title: "Checkout is not open yet", keyMode: "live", webhookSecretSet: true });
    expect(closed.nextStep).toContain("RAZORPAY_LIVE_CHECKOUT_ENABLED=true");

    const open = razorpayConfigurationFor(
      envWith({ ...PRODUCTION, ...keys(LIVE_KEY), RAZORPAY_LIVE_CHECKOUT_ENABLED: "true" }),
      WEBHOOK_URL,
    );
    expect(open).toMatchObject({ state: "ready", keyMode: "live" });
  });

  it("says plainly when production runs in test mode (test keys with RAZORPAY_LIVE_CHECKOUT_ENABLED)", () => {
    const ignored = razorpayConfigurationFor(envWith({ ...PRODUCTION, ...keys(TEST_KEY) }), WEBHOOK_URL);
    expect(ignored).toMatchObject({ state: "test-keys-ignored", title: "Test keys are ignored here", keyMode: "test" });
    expect(ignored.nextStep).toContain("set RAZORPAY_LIVE_CHECKOUT_ENABLED=true");

    const open = razorpayConfigurationFor(
      envWith({ ...PRODUCTION, ...keys(TEST_KEY), RAZORPAY_LIVE_CHECKOUT_ENABLED: "true" }),
      WEBHOOK_URL,
    );
    expect(open).toMatchObject({ state: "ready", title: "Checkout is open in test mode", keyMode: "test", webhookSecretSet: true });
    expect(open.explanation).toContain("anyone can get a membership");
    expect(open.nextStep).toContain("replace the test keys with the live keys");
    expect(formatRazorpayConfiguration(open)).toContain("State: ready (Checkout is open in test mode)");
    expect(JSON.stringify(open)).not.toMatch(/rzp_test_UNITconfig|unit_config_secret|unit_config_webhook/);

    // Outside a real production deployment, test keys keep the plain "Checkout is open" copy.
    expect(razorpayConfigurationFor(envWith(keys(TEST_KEY)), WEBHOOK_URL)).toMatchObject({ title: "Checkout is open", nextStep: null });
  });

  it("reads the key mode from the prefix only", () => {
    expect(razorpayKeyModeFor({ RAZORPAY_KEY_ID: TEST_KEY })).toBe("test");
    expect(razorpayKeyModeFor({ RAZORPAY_KEY_ID: LIVE_KEY })).toBe("live");
    expect(razorpayKeyModeFor({ RAZORPAY_KEY_ID: undefined })).toBeNull();
  });
});

describe("formatRazorpayConfiguration (pnpm razorpay:check)", () => {
  it("prints the state, key mode, webhook secret and webhook URL without calling anything", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const lines = formatRazorpayConfiguration(razorpayConfigurationFor(envWith({ ...PRODUCTION, ...keys(LIVE_KEY) }), WEBHOOK_URL));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(lines[0]).toContain("no network call");
    expect(lines).toContain("State: checkout-closed (Checkout is not open yet)");
    expect(lines).toContain("Key mode: live");
    expect(lines).toContain("Webhook secret: set");
    expect(lines).toContain(`Webhook URL: ${WEBHOOK_URL}`);
    expect(lines.some((line) => line.startsWith("  Next step: "))).toBe(true);
    expect(lines).toContain(
      "Webhook events to enable: payment.authorized, payment.captured, payment.failed, order.paid, refund.processed",
    );
  });

  it("never prints any part of a key or secret", () => {
    for (const keyId of [TEST_KEY, LIVE_KEY]) {
      const text = formatRazorpayConfiguration(razorpayConfigurationFor(envWith(keys(keyId)), WEBHOOK_URL)).join("\n");
      for (const secret of [keyId, keyId.slice(-6), keyId.slice("rzp_test_".length), SECRET, SECRET.slice(-6), WEBHOOK_SECRET, WEBHOOK_SECRET.slice(-6)]) {
        expect(text).not.toContain(secret);
      }
      expect(text).not.toMatch(/rzp_(test|live)_/);
    }
    const none = formatRazorpayConfiguration(razorpayConfigurationFor(envWith(), WEBHOOK_URL));
    expect(none).toContain("Key mode: no key configured");
    expect(none).toContain("Webhook secret: not set");
  });

  it("uses the app's webhook route", () => {
    expect(RAZORPAY_WEBHOOK_PATH).toBe("/api/webhooks/razorpay");
  });
});
