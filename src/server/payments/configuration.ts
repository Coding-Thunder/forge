import "server-only";
import { isRealProductionEnv, razorpayStateFor, type RazorpayState, type ServerEnv } from "@/lib/env";

/**
 * What this process's Razorpay configuration means (§21), shared by the admin
 * "Payment configuration" panel and `pnpm razorpay:check`. Pure: no network
 * call, no database, and never any part of a key or secret.
 */

/** Razorpay webhook events FORGE processes; enable exactly these in the Razorpay dashboard. */
export const RAZORPAY_WEBHOOK_EVENTS = [
  "payment.authorized",
  "payment.captured",
  "payment.failed",
  "order.paid",
  "refund.processed",
] as const;

/** The webhook route; register `absoluteUrl(RAZORPAY_WEBHOOK_PATH)` in the Razorpay dashboard. */
export const RAZORPAY_WEBHOOK_PATH = "/api/webhooks/razorpay";

export interface RazorpayStateCopy {
  title: string;
  explanation: string;
  /** What to do next, or null when nothing is needed. */
  nextStep: string | null;
}

export const RAZORPAY_STATE_COPY: Record<RazorpayState, RazorpayStateCopy> = {
  "not-configured": {
    title: "Payments are not configured",
    explanation: "No Razorpay keys are set for this deployment, so nobody can pay for a membership or a milestone.",
    nextStep:
      "Add RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET as secrets on the hosting platform, then redeploy.",
  },
  "live-keys-ignored": {
    title: "Live keys are ignored here",
    explanation:
      "This process holds live Razorpay keys but is not a production deployment, so it does not use them and no real payment can start.",
    nextStep: "Only a production deployment uses live keys. Remove them here: development runs without Razorpay keys, and the automated tests bring their own fixture keys.",
  },
  "test-keys-ignored": {
    title: "Test keys are ignored here",
    explanation:
      "This production deployment holds Razorpay test keys and RAZORPAY_LIVE_CHECKOUT_ENABLED is not set, so these keys are ignored: no checkout can open and test payments never give anyone access.",
    nextStep:
      "To try the payment flow in test mode, set RAZORPAY_LIVE_CHECKOUT_ENABLED=true and redeploy. To take real payments, replace the test keys with the live keys and the webhook secret once Razorpay approves the merchant account.",
  },
  "checkout-closed": {
    title: "Checkout is not open yet",
    explanation:
      "Live keys are configured, so existing payments are verified and webhooks are processed, but new checkouts stay closed.",
    nextStep:
      "After Razorpay approves the merchant account and the webhook below is set up, set RAZORPAY_LIVE_CHECKOUT_ENABLED=true and redeploy.",
  },
  ready: {
    title: "Checkout is open",
    explanation: "Members can pay for memberships through Razorpay, and payments are verified on the server.",
    nextStep: null,
  },
};

/**
 * The "ready" copy for test keys in a real production deployment
 * (RAZORPAY_LIVE_CHECKOUT_ENABLED with test keys, owner decision 2026-12-18):
 * checkout is open, but only for test payments, and anyone can use them.
 */
export const TEST_MODE_IN_PRODUCTION_COPY: RazorpayStateCopy = {
  title: "Checkout is open in test mode",
  explanation:
    "This production deployment holds Razorpay test keys and RAZORPAY_LIVE_CHECKOUT_ENABLED is on, so it runs Razorpay test mode. Payments use Razorpay's test cards and UPI ids, no money moves, and anyone can get a membership this way.",
  nextStep:
    "To take real payments, replace the test keys with the live keys and the Live Mode webhook secret, then redeploy (the switch stays on). Test memberships stop giving access once live keys are set.",
};

export type RazorpayKeyMode = "test" | "live";

/** The mode of the configured key id (`rzp_test_` or `rzp_live_`), or null without one. Never the key itself. */
export function razorpayKeyModeFor(e: Pick<ServerEnv, "RAZORPAY_KEY_ID">): RazorpayKeyMode | null {
  const keyId = e.RAZORPAY_KEY_ID ?? "";
  if (keyId.startsWith("rzp_live_")) return "live";
  if (keyId.startsWith("rzp_test_")) return "test";
  return null;
}

export interface RazorpayConfigurationSummary extends RazorpayStateCopy {
  state: RazorpayState;
  keyMode: RazorpayKeyMode | null;
  webhookSecretSet: boolean;
  /** The URL to register as the Razorpay webhook. */
  webhookUrl: string;
  webhookEvents: readonly string[];
}

/** The configuration summary for a parsed environment; `webhookUrl` is `absoluteUrl(RAZORPAY_WEBHOOK_PATH)`. */
export function razorpayConfigurationFor(e: ServerEnv, webhookUrl: string): RazorpayConfigurationSummary {
  const state = razorpayStateFor(e);
  const keyMode = razorpayKeyModeFor(e);
  const testModeInProduction = state === "ready" && keyMode === "test" && isRealProductionEnv(e);
  return {
    state,
    ...(testModeInProduction ? TEST_MODE_IN_PRODUCTION_COPY : RAZORPAY_STATE_COPY[state]),
    keyMode,
    webhookSecretSet: Boolean(e.RAZORPAY_WEBHOOK_SECRET),
    webhookUrl,
    webhookEvents: RAZORPAY_WEBHOOK_EVENTS,
  };
}

/** The report `pnpm razorpay:check` prints: plain lines, no keys, no secrets. */
export function formatRazorpayConfiguration(summary: RazorpayConfigurationSummary): string[] {
  const lines = [
    "Razorpay configuration (read from the environment; no network call was made)",
    `State: ${summary.state} (${summary.title})`,
    `  ${summary.explanation}`,
  ];
  if (summary.nextStep) lines.push(`  Next step: ${summary.nextStep}`);
  lines.push(
    `Key mode: ${summary.keyMode ?? "no key configured"}`,
    `Webhook secret: ${summary.webhookSecretSet ? "set" : "not set"}`,
    `Webhook URL: ${summary.webhookUrl}`,
    `Webhook events to enable: ${summary.webhookEvents.join(", ")}`,
  );
  return lines;
}
