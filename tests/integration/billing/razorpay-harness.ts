// What: an in-process Razorpay simulator for the F7 billing and payment integration tests, with the fixture TEST keys stubbed into the environment and helpers to pay orders and deliver signed webhooks straight to the handler.
// Inputs: none (the simulator binds to 127.0.0.1 on a free port; webhooks are queued, never sent over HTTP).
// Outputs: startBillingSimulator() → { url, sim, useTestKeys(), pay(), refund(), events(), deliver(), close() }.
import { vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { handleRazorpayWebhook } from "@/server/services/payments/webhooks";
import { createSimulatorServer, type SimulatorServer } from "../../e2e/razorpay-sim/server";
import type { CheckoutOutcome } from "../../e2e/razorpay-sim/state";
import type { SimEvent } from "../../e2e/razorpay-sim/webhooks";
import { E2E_RAZORPAY_KEY_ID, E2E_RAZORPAY_KEY_SECRET, E2E_RAZORPAY_WEBHOOK_SECRET } from "../../e2e/support/constants";

export const TEST_KEY_ID = E2E_RAZORPAY_KEY_ID;
export const TEST_KEY_SECRET = E2E_RAZORPAY_KEY_SECRET;
export const TEST_WEBHOOK_SECRET = E2E_RAZORPAY_WEBHOOK_SECRET;

export interface CheckoutResult {
  outcome: CheckoutOutcome;
  paymentId: string | null;
  orderId: string;
  signature: string | null;
}

export interface BillingSimulator {
  url: string;
  sim: SimulatorServer;
  /** Stub the fixture TEST keys (pointed at the simulator) into the environment; call in beforeEach. */
  useTestKeys(): void;
  /** What Checkout's buttons do: pay, fail, leave pending, or a forged success with a bad signature. */
  pay(orderId: string, outcome?: CheckoutOutcome, amount?: number): Promise<CheckoutResult>;
  /** A refund started in the Razorpay Dashboard: the remainder, or `amount` paise (a partial refund). */
  refund(paymentId: string, amount?: number): Promise<void>;
  /** Signed events the simulator queued for an order (manual webhook mode). */
  events(orderId: string): SimEvent[];
  /** Delivers one event to the webhook handler with its signature and event id. */
  deliver(event: SimEvent): ReturnType<typeof handleRazorpayWebhook>;
  close(): Promise<void>;
}

/** Starts the simulator in manual webhook mode (events are only queued) with the fixture test keys. */
export async function startBillingSimulator(): Promise<BillingSimulator> {
  const sim = createSimulatorServer({
    port: 0,
    webhookMode: "manual",
    webhookUrl: "http://127.0.0.1:9/unused",
    log: () => undefined,
  });
  const { url } = await sim.listen();

  return {
    url,
    sim,
    useTestKeys() {
      vi.stubEnv("RAZORPAY_KEY_ID", TEST_KEY_ID);
      vi.stubEnv("RAZORPAY_KEY_SECRET", TEST_KEY_SECRET);
      vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", TEST_WEBHOOK_SECRET);
      vi.stubEnv("RAZORPAY_API_BASE_URL", url);
      vi.stubEnv("RAZORPAY_CHECKOUT_URL", `${url}/v1/checkout.js`);
      resetEnvCache();
    },
    async pay(orderId, outcome = "success", amount) {
      const order = sim.state.order(orderId);
      const response = await fetch(`${url}/v1/checkout/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key_id: TEST_KEY_ID,
          order_id: orderId,
          amount: amount ?? order.amount,
          currency: order.currency,
          email: "payer@forge.test",
          outcome,
        }),
      });
      const body = (await response.json()) as Record<string, unknown>;
      if (!response.ok) throw new Error(`simulator checkout failed: ${response.status} ${JSON.stringify(body)}`);
      const paymentId =
        typeof body.razorpay_payment_id === "string" ? body.razorpay_payment_id : typeof body.payment_id === "string" ? body.payment_id : null;
      const signature = typeof body.razorpay_signature === "string" ? body.razorpay_signature : null;
      return { outcome, orderId, paymentId, signature };
    },
    async refund(paymentId, amount) {
      const response = await fetch(`${url}/v1/payments/${paymentId}/refund`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${TEST_KEY_ID}:${TEST_KEY_SECRET}`).toString("base64")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(amount === undefined ? {} : { amount }),
      });
      if (!response.ok) throw new Error(`simulator refund failed: ${response.status} ${await response.text()}`);
    },
    events(orderId) {
      return sim.webhooks.events.filter((event) => event.orderId === orderId);
    },
    deliver(event) {
      return handleRazorpayWebhook({ rawBody: event.rawBody, signature: event.signature, eventId: event.id });
    },
    async close() {
      await sim.close();
    },
  };
}
