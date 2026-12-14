// What: Vitest tests of the Razorpay simulator's REST API: startup refusal, Basic auth, order validation, entity shapes, the payment lifecycle, capture rules and refunds.
// Inputs: an in-process simulator on an ephemeral 127.0.0.1 port (fixture test keys) and a local webhook receiver.
// Outputs: assertions on HTTP statuses and Razorpay-shaped bodies.
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSimulatorServer, resolveSimulatorConfig, simulatorConfigFromEnv } from "../../e2e/razorpay-sim/server";
import type { OrderEntity, PaymentEntity, RefundEntity } from "../../e2e/razorpay-sim/state";
import { E2E_RAZORPAY_KEY_ID, SIM_DEFAULT_PORT, SIM_DEFAULT_WEBHOOK_URL } from "../../e2e/support/constants";
import { basicAuth, errorOf, http, pay, restGet, restPost, startSimulator, type RunningSimulator } from "./sim-harness";

let run: RunningSimulator;

beforeAll(async () => {
  run = await startSimulator();
});

afterAll(async () => {
  await run.close();
});

beforeEach(async () => {
  // Deliveries of the previous test must land before the receiver is cleared.
  await run.sim.idle();
  await run.client.reset();
  run.receiver.requests.length = 0;
});

async function createOrder(body: Record<string, unknown> = {}): Promise<OrderEntity> {
  const result = await restPost(run.url, "/v1/orders", { amount: 50_000, currency: "INR", receipt: "rcpt_unit_1", ...body });
  expect(result.status, result.text).toBe(200);
  return result.body as OrderEntity;
}

/** An order paid with Checkout; autoCapture decides whether the payment ends authorized or captured. */
async function paidPayment(options: { autoCapture: boolean }): Promise<{ order: OrderEntity; payment: PaymentEntity }> {
  await run.client.configure({ autoCapture: options.autoCapture });
  const order = await createOrder();
  const result = await pay(run.url, order, "success");
  expect(result.status, result.text).toBe(200);
  const paymentId = (result.body as { razorpay_payment_id: string }).razorpay_payment_id;
  const payment = (await restGet(run.url, `/v1/payments/${paymentId}`)).body as PaymentEntity;
  return { order, payment };
}

describe("startup", () => {
  it("refuses key ids that are not Razorpay test keys", () => {
    expect(() => createSimulatorServer({ keyId: "rzp_live_ABCDEFGHIJKLMN" })).toThrow(/only runs with test key ids/);
    expect(() => resolveSimulatorConfig({ keyId: "key_123" })).toThrow(/Refusing to start/);
    expect(resolveSimulatorConfig({ port: 0 }).keyId).toBe(E2E_RAZORPAY_KEY_ID);
  });

  it("reads SIM_* variables with fixture defaults", () => {
    expect(simulatorConfigFromEnv({})).toMatchObject({ port: SIM_DEFAULT_PORT, keyId: E2E_RAZORPAY_KEY_ID, webhookUrl: SIM_DEFAULT_WEBHOOK_URL });
    expect(simulatorConfigFromEnv({ SIM_PORT: "4555", SIM_KEY_ID: "rzp_test_Other0000000001", SIM_WEBHOOK_URL: "http://127.0.0.1:9/x" })).toMatchObject({
      port: 4555,
      keyId: "rzp_test_Other0000000001",
      webhookUrl: "http://127.0.0.1:9/x",
    });
  });

  it("listens on 127.0.0.1 only and answers /health", async () => {
    expect((run.sim.server.address() as AddressInfo).address).toBe("127.0.0.1");
    const health = await http(`${run.url}/health`);
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ status: "ok", mode: "test", keyId: E2E_RAZORPAY_KEY_ID });
  });
});

describe("authentication", () => {
  it("answers 401 with Razorpay's error body without or with wrong credentials", async () => {
    for (const auth of [undefined, basicAuth(E2E_RAZORPAY_KEY_ID, "wrong-secret"), basicAuth("rzp_test_Other0000000001"), "Bearer token"]) {
      const result = await http(`${run.url}/v1/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(auth ? { Authorization: auth } : {}) },
        body: JSON.stringify({ amount: 50_000, currency: "INR" }),
      });
      expect(result.status).toBe(401);
      expect(result.body).toEqual({
        error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed", source: "NA", step: "NA", reason: "NA", metadata: {} },
      });
    }
    expect((await restGet(run.url, "/v1/orders/order_DoesNotExist01", basicAuth(E2E_RAZORPAY_KEY_ID, "nope"))).status).toBe(401);
  });

  it("answers 404 for unknown paths and 405 for wrong methods", async () => {
    expect((await restGet(run.url, "/v1/unknown")).status).toBe(404);
    const wrongMethod = await http(`${run.url}/v1/orders`, { headers: { Authorization: basicAuth() } });
    expect(wrongMethod.status).toBe(405);
    expect(errorOf(wrongMethod).code).toBe("BAD_REQUEST_ERROR");
  });
});

describe("POST /v1/orders", () => {
  it("creates an order entity like Razorpay's", async () => {
    const before = Math.floor(Date.now() / 1000);
    const order = await createOrder({ notes: { purpose: "membership", plan: "MONTHLY" } });
    expect(order).toEqual({
      id: expect.stringMatching(/^order_[A-Za-z0-9]{14}$/),
      entity: "order",
      amount: 50_000,
      amount_paid: 0,
      amount_due: 50_000,
      currency: "INR",
      receipt: "rcpt_unit_1",
      offer_id: null,
      status: "created",
      attempts: 0,
      notes: { purpose: "membership", plan: "MONTHLY" },
      created_at: expect.any(Number),
    });
    expect(order.created_at).toBeGreaterThanOrEqual(before);
    expect(order.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
    expect((await restGet(run.url, `/v1/orders/${order.id}`)).body).toEqual(order);
  });

  it("returns notes as [] when there are none, and accepts form-encoded bodies", async () => {
    expect((await createOrder({ notes: undefined })).notes).toEqual([]);
    const form = await http(`${run.url}/v1/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basicAuth() },
      body: "amount=12345&currency=INR&receipt=form_1&notes[source]=form",
    });
    expect(form.status).toBe(200);
    expect(form.body).toMatchObject({ amount: 12_345, receipt: "form_1", notes: { source: "form" } });
  });

  it.each([
    [{ currency: "INR" }, "amount", "The amount field is required."],
    [{ amount: 99, currency: "INR" }, "amount", "Order amount less than minimum amount allowed"],
    [{ amount: 100.5, currency: "INR" }, "amount", "The amount must be an integer."],
    [{ amount: "abc", currency: "INR" }, "amount", "The amount must be an integer."],
    [{ amount: 50_000 }, "currency", "The currency field is required."],
    [{ amount: 50_000, currency: "USD" }, "currency", "The selected currency is invalid. The simulator supports INR only."],
    [{ amount: 50_000, currency: "INR", receipt: "r".repeat(41) }, "receipt", "The receipt may not be greater than 40 characters."],
    [{ amount: 50_000, currency: "INR", notes: Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`k${i}`, "v"])) }, "notes", "The notes field may have at most 15 keys."],
    [{ amount: 50_000, currency: "INR", notes: "text" }, "notes", "The notes field must be a key-value object."],
  ])("rejects %j with a 400 on %s", async (body, field, description) => {
    const result = await restPost(run.url, "/v1/orders", body);
    expect(result.status).toBe(400);
    expect(errorOf(result)).toMatchObject({ code: "BAD_REQUEST_ERROR", field, description });
  });

  it("accepts 100 paise and 40-character receipts, and 400s on a malformed JSON body", async () => {
    expect((await createOrder({ amount: 100, receipt: "r".repeat(40) })).amount).toBe(100);
    const malformed = await http(`${run.url}/v1/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: basicAuth() },
      body: "{not json",
    });
    expect(malformed.status).toBe(400);
  });

  it("400s with 'The id provided does not exist' for unknown ids", async () => {
    for (const path of ["/v1/orders/order_Unknown0000001", "/v1/orders/order_Unknown0000001/payments", "/v1/payments/pay_Unknown00000001", "/v1/refunds/rfnd_Unknown0000001"]) {
      const result = await restGet(run.url, path);
      expect(result.status, path).toBe(400);
      expect(errorOf(result).description).toBe("The id provided does not exist");
    }
  });
});

describe("payments", () => {
  it("lists an order's payments as a collection and returns the payment entity", async () => {
    const order = await createOrder();
    expect((await restGet(run.url, `/v1/orders/${order.id}/payments`)).body).toEqual({ entity: "collection", count: 0, items: [] });
    const result = await pay(run.url, order, "success");
    const paymentId = (result.body as { razorpay_payment_id: string }).razorpay_payment_id;
    const payment = (await restGet(run.url, `/v1/payments/${paymentId}`)).body as PaymentEntity;
    expect(payment).toMatchObject({
      id: expect.stringMatching(/^pay_[A-Za-z0-9]{14}$/),
      entity: "payment",
      amount: 50_000,
      currency: "INR",
      status: "captured",
      order_id: order.id,
      invoice_id: null,
      international: false,
      method: "card",
      amount_refunded: 0,
      refund_status: null,
      captured: true,
      description: "Unit test payment",
      email: "payer@e2e.forge.test",
      contact: "+919000000001",
      notes: [],
      error_code: null,
      error_description: null,
      error_source: null,
      error_step: null,
      error_reason: null,
      created_at: expect.any(Number),
    });
    expect(payment.fee).toBe(1_180);
    expect(payment.tax).toBe(180);
    const list = (await restGet(run.url, `/v1/orders/${order.id}/payments`)).body as { entity: string; count: number; items: PaymentEntity[] };
    expect(list).toMatchObject({ entity: "collection", count: 1 });
    expect(list.items[0]?.id).toBe(paymentId);
    expect((await restGet(run.url, `/v1/orders/${order.id}`)).body).toMatchObject({ status: "paid", amount_paid: 50_000, amount_due: 0, attempts: 1 });
  });

  it("uses Razorpay's defaults for payments without customer details", async () => {
    const order = await createOrder();
    const result = await pay(run.url, order, "pending", { email: null, contact: null });
    const payment = (await restGet(run.url, `/v1/payments/${(result.body as { payment_id: string }).payment_id}`)).body as PaymentEntity;
    expect(payment).toMatchObject({ status: "created", email: "void@razorpay.com", contact: "+919999999999", fee: null, tax: null });
    expect((await restGet(run.url, `/v1/orders/${order.id}`)).body).toMatchObject({ status: "attempted", attempts: 1 });
  });
});

describe("POST /v1/payments/:id/capture", () => {
  it("captures an authorized payment for the exact amount and currency, once", async () => {
    const { order, payment } = await paidPayment({ autoCapture: false });
    expect(payment).toMatchObject({ status: "authorized", captured: false });
    expect((await restGet(run.url, `/v1/orders/${order.id}`)).body).toMatchObject({ status: "attempted" });

    const missing = await restPost(run.url, `/v1/payments/${payment.id}/capture`, { currency: "INR" });
    expect(missing.status).toBe(400);
    expect(errorOf(missing)).toMatchObject({ field: "amount", description: "The amount field is required." });

    const wrongAmount = await restPost(run.url, `/v1/payments/${payment.id}/capture`, { amount: 49_999, currency: "INR" });
    expect(wrongAmount.status).toBe(400);
    expect(errorOf(wrongAmount)).toMatchObject({ field: "amount", description: "Capture amount must be equal to the amount authorized" });

    const wrongCurrency = await restPost(run.url, `/v1/payments/${payment.id}/capture`, { amount: 50_000, currency: "USD" });
    expect(wrongCurrency.status).toBe(400);
    expect(errorOf(wrongCurrency).field).toBe("currency");

    const captured = await restPost(run.url, `/v1/payments/${payment.id}/capture`, { amount: 50_000, currency: "INR" });
    expect(captured.status).toBe(200);
    expect(captured.body).toMatchObject({ id: payment.id, status: "captured", captured: true, fee: 1_180, tax: 180 });
    expect((await restGet(run.url, `/v1/orders/${order.id}`)).body).toMatchObject({ status: "paid", amount_paid: 50_000, amount_due: 0 });

    const again = await restPost(run.url, `/v1/payments/${payment.id}/capture`, { amount: 50_000, currency: "INR" });
    expect(again.status).toBe(400);
    expect(errorOf(again).description).toBe("This payment has already been captured");
  });

  it("refuses to capture created (pending) and failed payments", async () => {
    const order = await createOrder();
    const pending = await pay(run.url, order, "pending");
    const pendingId = (pending.body as { payment_id: string }).payment_id;
    const capturePending = await restPost(run.url, `/v1/payments/${pendingId}/capture`, { amount: 50_000, currency: "INR" });
    expect(capturePending.status).toBe(400);
    expect(errorOf(capturePending).description).toBe("Only payments which have been authorized and not yet captured can be captured");

    const failed = await pay(run.url, order, "fail");
    const failedId = (failed.body as { error: { metadata: { payment_id: string } } }).error.metadata.payment_id;
    const captureFailed = await restPost(run.url, `/v1/payments/${failedId}/capture`, { amount: 50_000, currency: "INR" });
    expect(captureFailed.status).toBe(400);
    expect(errorOf(captureFailed).description).toBe("Only payments which have been authorized and not yet captured can be captured");
  });
});

describe("POST /v1/payments/:id/refund", () => {
  it("refunds partially, then fully, with refund entities and payment updates", async () => {
    const { payment } = await paidPayment({ autoCapture: true });
    const partial = await restPost(run.url, `/v1/payments/${payment.id}/refund`, { amount: 20_000, notes: { reason: "unit" }, receipt: "refund_1" });
    expect(partial.status, partial.text).toBe(200);
    const refund = partial.body as RefundEntity;
    expect(refund).toEqual({
      id: expect.stringMatching(/^rfnd_[A-Za-z0-9]{14}$/),
      entity: "refund",
      amount: 20_000,
      currency: "INR",
      payment_id: payment.id,
      notes: { reason: "unit" },
      receipt: "refund_1",
      acquirer_data: { arn: null },
      created_at: expect.any(Number),
      batch_id: null,
      status: "processed",
      speed_processed: "normal",
      speed_requested: "normal",
    });
    expect((await restGet(run.url, `/v1/payments/${payment.id}`)).body).toMatchObject({ status: "captured", amount_refunded: 20_000, refund_status: "partial" });

    const tooMuch = await restPost(run.url, `/v1/payments/${payment.id}/refund`, { amount: 30_001 });
    expect(tooMuch.status).toBe(400);
    expect(errorOf(tooMuch)).toMatchObject({ field: "amount", description: "The refund amount provided is greater than amount captured" });

    const tooSmall = await restPost(run.url, `/v1/payments/${payment.id}/refund`, { amount: 99 });
    expect(tooSmall.status).toBe(400);

    const rest = await restPost(run.url, `/v1/payments/${payment.id}/refund`, { speed: "optimum" });
    expect(rest.status).toBe(200);
    expect(rest.body).toMatchObject({ amount: 30_000, speed_requested: "optimum", speed_processed: "instant", notes: [] });
    expect((await restGet(run.url, `/v1/payments/${payment.id}`)).body).toMatchObject({ status: "refunded", amount_refunded: 50_000, refund_status: "full" });

    const again = await restPost(run.url, `/v1/payments/${payment.id}/refund`, {});
    expect(again.status).toBe(400);
    expect(errorOf(again).description).toBe("The payment has been fully refunded already");

    const list = (await restGet(run.url, `/v1/payments/${payment.id}/refunds`)).body as { entity: string; count: number; items: RefundEntity[] };
    expect(list).toMatchObject({ entity: "collection", count: 2 });
    expect((await restGet(run.url, `/v1/refunds/${refund.id}`)).body).toEqual(refund);
  });

  it("refuses refunds of payments that are not captured, and invalid speeds", async () => {
    const { payment } = await paidPayment({ autoCapture: false });
    const notCaptured = await restPost(run.url, `/v1/payments/${payment.id}/refund`, {});
    expect(notCaptured.status).toBe(400);
    expect(errorOf(notCaptured).description).toBe("Only captured payments can be refunded");
    const badSpeed = await restPost(run.url, `/v1/payments/${payment.id}/refund`, { speed: "warp" });
    expect(badSpeed.status).toBe(400);
    expect(errorOf(badSpeed).field).toBe("speed");
  });

  it("sends refund.processed with the refund and the payment", async () => {
    const { payment } = await paidPayment({ autoCapture: true });
    await run.receiver.waitForRequests(3);
    await restPost(run.url, `/v1/payments/${payment.id}/refund`, { amount: 10_000 });
    const [, , , refundEvent] = await run.receiver.waitForRequests(4);
    const body = JSON.parse(refundEvent?.rawBody ?? "{}") as { event: string; contains: string[]; payload: { refund: { entity: RefundEntity }; payment: { entity: PaymentEntity } } };
    expect(body.event).toBe("refund.processed");
    expect(body.contains).toEqual(["refund", "payment"]);
    expect(body.payload.refund.entity).toMatchObject({ amount: 10_000, payment_id: payment.id, status: "processed" });
    expect(body.payload.payment.entity).toMatchObject({ id: payment.id, amount_refunded: 10_000, refund_status: "partial" });
  });
});
