// What: browser tests of the Razorpay simulator's Checkout modal through /sim/test-page: every outcome (success, failure and retry, invalid signature, pending, close, Escape), refusals, keyboard use and webhook delivery modes.
// Inputs: the simulator from playwright.config.ts (runs with E2E_SIM_ONLY=1, no app needed); each test creates its own order and routes that order's webhooks to its own local receiver.
// Outputs: assertions on the handler/failure/dismiss callbacks, independently computed HMAC signatures, simulator state and the webhook requests received.
import { createHmac } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import type { TestPageResults } from "../razorpay-sim/test-page";
import type { WebhookBody } from "../razorpay-sim/webhooks";
import { E2E_RAZORPAY_KEY_SECRET, E2E_RAZORPAY_WEBHOOK_SECRET, SIM_ACCOUNT_ID } from "../support/constants";
import { expect, test } from "../support/fixtures";
import { SimulatorError, type OrderEntity } from "../support/sim-client";
import { startWebhookReceiver, type ReceivedRequest, type WebhookReceiver } from "../support/webhook-receiver";

const DIALOG_NAME = "Razorpay test checkout (simulator)";
const PAY_BUTTONS = ["Pay successfully", "Fail payment", "Pay with invalid signature", "Leave payment pending"] as const;
const AMOUNT = 49_900;
const AMOUNT_TEXT = "₹499.00";

const it = test.extend<{ receiver: WebhookReceiver; payer: string; order: OrderEntity }>({
  receiver: async ({}, provide) => {
    const receiver = await startWebhookReceiver();
    try {
      await provide(receiver);
    } finally {
      await receiver.close();
    }
  },
  payer: async ({ uniqueEmail }, provide) => {
    await provide(uniqueEmail("CLIENT"));
  },
  // A fresh order whose webhooks go to this test's receiver only (parallel tests never share them).
  order: async ({ sim, receiver }, provide, testInfo) => {
    const order = await sim.createOrder({
      amount: AMOUNT,
      receipt: `harness_w${testInfo.workerIndex}_${Date.now().toString(36)}`,
      notes: { purpose: "e2e-harness" },
    });
    await sim.configure({ scope: { orderId: order.id }, webhookUrl: `${receiver.url}/api/webhooks/razorpay` });
    try {
      await provide(order);
    } finally {
      await sim.clearScope({ orderId: order.id });
    }
  },
});

function checkoutDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: DIALOG_NAME });
}

function results(page: Page): Promise<TestPageResults> {
  return page.evaluate(() => (window as unknown as { __rzpSim: TestPageResults }).__rzpSim);
}

function hmacHex(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data).digest("hex");
}

/** Checks one received webhook like the app must (HMAC of the raw body) and returns the parsed body. */
function verifiedWebhook(request: ReceivedRequest): WebhookBody & { eventId: string } {
  expect(request.method).toBe("POST");
  expect(request.path).toBe("/api/webhooks/razorpay");
  expect(request.headers["content-type"]).toBe("application/json");
  expect(request.headers["x-razorpay-signature"]).toBe(hmacHex(E2E_RAZORPAY_WEBHOOK_SECRET, request.rawBody));
  const eventId = String(request.headers["x-razorpay-event-id"]);
  expect(eventId).toMatch(/^evt_[A-Za-z0-9]{14}$/);
  const body = JSON.parse(request.rawBody) as WebhookBody;
  expect(body).toMatchObject({ entity: "event", account_id: SIM_ACCOUNT_ID });
  return { ...body, eventId };
}

async function openReadyCheckout(page: Page): Promise<Locator> {
  const dialog = checkoutDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(AMOUNT_TEXT);
  await expect(dialog.getByRole("button", { name: "Pay successfully" })).toBeEnabled();
  return dialog;
}

test.describe("Razorpay simulator Checkout", { tag: "@harness" }, () => {
  it("Pay successfully: signed handler response, captured payment, three signed webhooks in order", async ({ page, sim, order, receiver, payer }) => {
    await page.goto(sim.testPageUrl(order.id, { email: payer, description: "Harness membership" }));
    const dialog = checkoutDialog(page);

    await test.step("the modal shows the order", async () => {
      await openReadyCheckout(page);
      await expect(dialog).toContainText("Harness membership");
      await expect(dialog).toContainText(`Order ${order.id}`);
      await expect(dialog).toContainText(/test mode/i);
      for (const name of [...PAY_BUTTONS, "Close"]) await expect(dialog.getByRole("button", { name, exact: true })).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Pay successfully" })).toBeFocused();
    });

    await dialog.getByRole("button", { name: "Pay successfully" }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await results(page)).handlerCalls.length).toBe(1);
    const outcome = await results(page);
    const call = outcome.handlerCalls[0];
    if (!call) throw new Error("no handler call");

    await test.step("the handler gets Razorpay's response with a valid signature", async () => {
      expect(call.razorpay_order_id).toBe(order.id);
      expect(call.razorpay_payment_id).toMatch(/^pay_[A-Za-z0-9]{14}$/);
      expect(call.razorpay_signature).toBe(hmacHex(E2E_RAZORPAY_KEY_SECRET, `${order.id}|${call.razorpay_payment_id}`));
      expect(outcome.failures).toHaveLength(0);
      expect(outcome.dismissals).toBe(0);
    });

    await test.step("the payment is captured and the order paid", async () => {
      const payment = await sim.getPayment(call.razorpay_payment_id);
      expect(payment).toMatchObject({ status: "captured", captured: true, amount: AMOUNT, order_id: order.id, email: payer, method: "card" });
      expect(await sim.getOrder(order.id)).toMatchObject({ status: "paid", amount_paid: AMOUNT, amount_due: 0, attempts: 1 });
    });

    await test.step("payment.authorized, payment.captured and order.paid arrive signed, in order", async () => {
      const received = (await receiver.waitForRequests(3)).map(verifiedWebhook);
      expect(received.map((event) => event.event)).toEqual(["payment.authorized", "payment.captured", "order.paid"]);
      expect(new Set(received.map((event) => event.eventId)).size).toBe(3);
      expect(received[0]?.payload.payment?.entity).toMatchObject({ id: call.razorpay_payment_id, status: "authorized" });
      expect(received[1]?.payload.payment?.entity).toMatchObject({ id: call.razorpay_payment_id, status: "captured" });
      expect(received[2]?.contains).toEqual(["payment", "order"]);
      expect(received[2]?.payload.order?.entity).toMatchObject({ id: order.id, status: "paid", amount_paid: AMOUNT });
      const deliveries = await sim.waitForDeliveries({ orderId: order.id }, 3);
      expect(deliveries.map((delivery) => [delivery.status, delivery.ok, delivery.signatureValid])).toEqual([
        [200, true, true],
        [200, true, true],
        [200, true, true],
      ]);
    });
  });

  it("Fail payment: payment.failed callback and webhook, the modal stays open, a retry succeeds", async ({ page, sim, order, receiver, payer }) => {
    await page.goto(sim.testPageUrl(order.id, { email: payer }));
    const dialog = await openReadyCheckout(page);

    await dialog.getByRole("button", { name: "Fail payment" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Payment failed");
    await expect.poll(async () => (await results(page)).failures.length).toBe(1);
    const failure = (await results(page)).failures[0]?.error;
    expect(failure).toMatchObject({
      code: "BAD_REQUEST_ERROR",
      source: "bank",
      step: "payment_authorization",
      reason: "payment_failed",
      metadata: { order_id: order.id },
    });
    const failedPaymentId = failure?.metadata.payment_id ?? "";
    expect(failedPaymentId).toMatch(/^pay_[A-Za-z0-9]{14}$/);
    expect(await sim.getPayment(failedPaymentId)).toMatchObject({ status: "failed", error_code: "BAD_REQUEST_ERROR", error_reason: "payment_failed" });

    await test.step("retry in the same modal", async () => {
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Pay successfully" }).click();
      await expect(dialog).toBeHidden();
      await expect.poll(async () => (await results(page)).handlerCalls.length).toBe(1);
    });
    const call = (await results(page)).handlerCalls[0];
    expect(call?.razorpay_payment_id).not.toBe(failedPaymentId);
    expect(await sim.getOrder(order.id)).toMatchObject({ status: "paid", attempts: 2 });

    const events = (await receiver.waitForRequests(4)).map(verifiedWebhook);
    expect(events.map((event) => event.event)).toEqual(["payment.failed", "payment.authorized", "payment.captured", "order.paid"]);
    expect(events[0]?.payload.payment?.entity).toMatchObject({ id: failedPaymentId, status: "failed", error_reason: "payment_failed" });
  });

  it("Pay with invalid signature: a forged success, no payment, no webhook", async ({ page, sim, order, payer }) => {
    await page.goto(sim.testPageUrl(order.id, { email: payer }));
    const dialog = await openReadyCheckout(page);
    await dialog.getByRole("button", { name: "Pay with invalid signature" }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await results(page)).handlerCalls.length).toBe(1);
    const call = (await results(page)).handlerCalls[0];
    if (!call) throw new Error("no handler call");

    expect(call.razorpay_order_id).toBe(order.id);
    expect(call.razorpay_payment_id).toMatch(/^pay_[A-Za-z0-9]{14}$/);
    expect(call.razorpay_signature).toMatch(/^[0-9a-f]{64}$/);
    expect(call.razorpay_signature).not.toBe(hmacHex(E2E_RAZORPAY_KEY_SECRET, `${order.id}|${call.razorpay_payment_id}`));
    const lookup = await sim.getPayment(call.razorpay_payment_id).catch((error: unknown) => error);
    expect(lookup).toBeInstanceOf(SimulatorError);
    expect((lookup as SimulatorError).status).toBe(400);
    expect((lookup as SimulatorError).message).toContain("The id provided does not exist");

    const state = await sim.state({ orderId: order.id });
    expect(state.payments).toHaveLength(0);
    expect(state.events).toHaveLength(0);
    expect(state.orders[0]).toMatchObject({ id: order.id, status: "created", attempts: 0 });
    expect(state.checkouts.map((attempt) => [attempt.action, attempt.accepted])).toContainEqual(["invalid_signature", true]);
  });

  it("Leave payment pending: ondismiss only; the control endpoint completes it later with webhooks", async ({ page, sim, order, receiver, payer }) => {
    await page.goto(sim.testPageUrl(order.id, { email: payer }));
    const dialog = await openReadyCheckout(page);
    await dialog.getByRole("button", { name: "Leave payment pending" }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await results(page)).dismissals).toBe(1);
    expect((await results(page)).handlerCalls).toHaveLength(0);

    const pending = await sim.state({ orderId: order.id });
    expect(pending.payments).toHaveLength(1);
    expect(pending.payments[0]).toMatchObject({ status: "created", order_id: order.id, email: payer });
    expect(pending.orders[0]).toMatchObject({ status: "attempted", attempts: 1 });
    expect(pending.events).toHaveLength(0);

    const paymentId = pending.payments[0]?.id ?? "";
    expect(await sim.completePayment(paymentId)).toMatchObject({ id: paymentId, status: "captured" });
    const events = (await receiver.waitForRequests(3)).map(verifiedWebhook);
    expect(events.map((event) => event.event)).toEqual(["payment.authorized", "payment.captured", "order.paid"]);
    expect(await sim.getOrder(order.id)).toMatchObject({ status: "paid" });
  });

  it("Close and Escape dismiss the modal without a payment and restore focus", async ({ page, sim, order }) => {
    await page.goto(sim.testPageUrl(order.id, { autoOpen: false }));
    const open = page.getByRole("button", { name: "Open checkout" });
    const dialog = checkoutDialog(page);

    await open.click();
    await openReadyCheckout(page);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await results(page)).dismissals).toBe(1);
    await expect(open).toBeFocused();

    await open.click();
    await openReadyCheckout(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await results(page)).dismissals).toBe(2);

    const outcome = await results(page);
    expect(outcome.handlerCalls).toHaveLength(0);
    expect(outcome.failures).toHaveLength(0);
    expect((await sim.state({ orderId: order.id })).payments).toHaveLength(0);
  });

  it("modal.escape = false keeps the modal open on Escape; Tab stays inside the modal", async ({ page, sim, order }) => {
    await page.goto(sim.testPageUrl(order.id, { escape: false }));
    const dialog = await openReadyCheckout(page);
    const first = dialog.getByRole("button", { name: "Pay successfully" });
    const close = dialog.getByRole("button", { name: "Close" });

    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();

    await expect(first).toBeFocused();
    for (let index = 0; index < PAY_BUTTONS.length + 1; index += 1) await page.keyboard.press("Tab");
    await expect(first).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(close).toBeFocused();

    await close.click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await results(page)).dismissals).toBe(1);
  });

  it("refuses a wrong key: an error in the modal, payment buttons disabled, nothing created", async ({ page, sim, order }) => {
    await page.goto(sim.testPageUrl(order.id, { key: "rzp_test_WRONGkey0000001" }));
    const dialog = checkoutDialog(page);
    await expect(dialog.getByRole("alert")).toContainText("The api key provided is invalid");
    await expect(dialog).toContainText("Payment not available");
    for (const name of PAY_BUTTONS) await expect(dialog.getByRole("button", { name, exact: true })).toBeDisabled();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect.poll(async () => (await results(page)).dismissals).toBe(1);

    const state = await sim.state({ orderId: order.id });
    expect(state.payments).toHaveLength(0);
    expect(state.checkouts.map((attempt) => [attempt.action, attempt.accepted])).toEqual([["session", false]]);
  });

  it("refuses an amount that differs from the order", async ({ page, sim, order }) => {
    await page.goto(sim.testPageUrl(order.id, { amount: AMOUNT + 100 }));
    const dialog = checkoutDialog(page);
    await expect(dialog.getByRole("alert")).toContainText(`does not match the order amount (${AMOUNT})`);
    for (const name of PAY_BUTTONS) await expect(dialog.getByRole("button", { name, exact: true })).toBeDisabled();
    expect((await sim.state({ orderId: order.id })).payments).toHaveLength(0);
  });

  it("manual webhook mode with duplicates: nothing is sent until a scoped flush; replay and forged events", async ({ page, sim, order, receiver, payer }) => {
    await sim.configure({ scope: { orderId: order.id }, webhookMode: "manual", duplicateDeliveries: 2 });
    await page.goto(sim.testPageUrl(order.id, { email: payer }));
    const dialog = await openReadyCheckout(page);
    await dialog.getByRole("button", { name: "Pay successfully" }).click();
    await expect.poll(async () => (await results(page)).handlerCalls.length).toBe(1);

    const queued = await sim.waitForEvents({ orderId: order.id, status: "queued" }, 3);
    expect(queued.map((event) => event.event)).toEqual(["payment.authorized", "payment.captured", "order.paid"]);
    expect(receiver.requests).toHaveLength(0);

    await test.step("a scoped flush delivers each event twice with the same id, body and signature", async () => {
      const deliveries = await sim.flushWebhooks({ orderId: order.id });
      expect(deliveries.map((delivery) => delivery.kind)).toEqual(["flush", "duplicate", "flush", "duplicate", "flush", "duplicate"]);
      const received = await receiver.waitForRequests(6);
      const byId = new Map<string, ReceivedRequest[]>();
      for (const request of received) {
        verifiedWebhook(request);
        const id = String(request.headers["x-razorpay-event-id"]);
        byId.set(id, [...(byId.get(id) ?? []), request]);
      }
      expect(byId.size).toBe(3);
      for (const copies of byId.values()) {
        expect(copies).toHaveLength(2);
        expect(copies[1]?.rawBody).toBe(copies[0]?.rawBody);
        expect(copies[1]?.headers["x-razorpay-signature"]).toBe(copies[0]?.headers["x-razorpay-signature"]);
      }
    });

    await test.step("replay sends an event again unchanged", async () => {
      const event = queued[1];
      if (!event) throw new Error("missing event");
      const delivery = await sim.replayWebhook(event.id);
      expect(delivery).toMatchObject({ eventId: event.id, kind: "replay", status: 200, signatureValid: true });
      const last = (await receiver.waitForRequests(7)).at(-1);
      expect(last?.headers["x-razorpay-event-id"]).toBe(event.id);
      expect(last?.rawBody).toBe(event.rawBody);
    });

    await test.step("a forged event carries a signature the webhook secret does not produce", async () => {
      const paymentId = (await results(page)).handlerCalls[0]?.razorpay_payment_id ?? "";
      const delivery = await sim.forgeWebhook({ paymentId, url: `${receiver.url}/api/webhooks/razorpay` });
      expect(delivery).toMatchObject({ kind: "forged", signatureValid: false, status: 200 });
      const forged = (await receiver.waitForRequests(8)).at(-1);
      if (!forged) throw new Error("no forged request");
      expect(forged.headers["x-razorpay-signature"]).toMatch(/^[0-9a-f]{64}$/);
      expect(forged.headers["x-razorpay-signature"]).not.toBe(hmacHex(E2E_RAZORPAY_WEBHOOK_SECRET, forged.rawBody));
      // Forged deliveries are not events: the order still has exactly its three.
      expect((await sim.state({ orderId: order.id })).events).toHaveLength(3);
    });
  });
});
