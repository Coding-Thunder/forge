// What: Vitest tests of the simulator's Checkout side: checkout.js, CORS preflight, the session/pay endpoints behind the modal (every outcome), signatures checked independently and with the razorpay SDK, control endpoints and the test page.
// Inputs: an in-process simulator on an ephemeral 127.0.0.1 port with the fixture test keys, a local webhook receiver.
// Outputs: assertions on responses, stored state and signatures.
import { validatePaymentVerification } from "razorpay/dist/utils/razorpay-utils";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { checkoutScript, simulatorBaseUrl } from "../../e2e/razorpay-sim/checkout-script";
import type { OrderEntity } from "../../e2e/razorpay-sim/state";
import { E2E_RAZORPAY_KEY_ID, E2E_RAZORPAY_KEY_SECRET } from "../../e2e/support/constants";
import { browserPost, checkoutBody, errorOf, http, independentHmac, pay, rawRequest, startSimulator, type RunningSimulator } from "./sim-harness";

let run: RunningSimulator;

beforeAll(async () => {
  run = await startSimulator();
});

afterAll(async () => {
  await run.close();
});

beforeEach(async () => {
  await run.sim.idle();
  await run.client.reset();
  run.receiver.requests.length = 0;
});

function newOrder(amount = 75_000): Promise<OrderEntity> {
  return run.client.createOrder({ amount, receipt: "rcpt_checkout" });
}

describe("GET /v1/checkout.js", () => {
  it("serves the Checkout stand-in with the simulator's own base URL embedded", async () => {
    const result = await http(`${run.url}/v1/checkout.js`);
    expect(result.status).toBe(200);
    expect(result.headers.get("content-type")).toContain("application/javascript");
    expect(result.text).toContain('"Razorpay test checkout (simulator)"');
    expect(result.text).toContain(`var SIM_BASE = ${JSON.stringify(run.url)};`);
    for (const label of ["Pay successfully", "Fail payment", "Pay with invalid signature", "Leave payment pending", "Close"]) {
      expect(result.text).toContain(`"${label}"`);
    }
  });

  it("only embeds plain host[:port] values from the Host header", () => {
    expect(simulatorBaseUrl("127.0.0.1:4010", "fallback:1")).toBe("http://127.0.0.1:4010");
    expect(simulatorBaseUrl('evil.test"/><script>', "127.0.0.1:4010")).toBe("http://127.0.0.1:4010");
    expect(simulatorBaseUrl(undefined, "127.0.0.1:4010")).toBe("http://127.0.0.1:4010");
    expect(checkoutScript("http://a</script>b")).toContain('"http://a\\u003c/script>b"');
  });
});

describe("CORS", () => {
  it("answers the preflight of browser-facing routes and echoes the origin and requested headers", async () => {
    const result = await rawRequest(`${run.url}/v1/checkout/pay`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://127.0.0.1:3200",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type, x-forwarded-for",
        "Access-Control-Request-Private-Network": "true",
      },
    });
    expect(result.status).toBe(204);
    expect(result.headers.get("access-control-allow-origin")).toBe("http://127.0.0.1:3200");
    expect(result.headers.get("access-control-allow-methods")).toBe("GET, POST, OPTIONS");
    expect(result.headers.get("access-control-allow-headers")).toBe("content-type, x-forwarded-for");
    expect(result.headers.get("access-control-allow-private-network")).toBe("true");
    expect(result.headers.get("access-control-max-age")).toBe("600");
  });

  it("adds Access-Control-Allow-Origin to browser responses, never to the REST API", async () => {
    const order = await newOrder();
    const session = await rawRequest(`${run.url}/v1/checkout/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:3200" },
      body: JSON.stringify(checkoutBody(order)),
    });
    expect(session.status).toBe(200);
    expect(session.headers.get("access-control-allow-origin")).toBe("http://127.0.0.1:3200");

    const restPreflight = await rawRequest(`${run.url}/v1/orders`, {
      method: "OPTIONS",
      headers: { Origin: "http://127.0.0.1:3200", "Access-Control-Request-Method": "POST" },
    });
    expect(restPreflight.headers.get("access-control-allow-origin")).toBeNull();
    expect(restPreflight.status).toBe(204);
    expect((await rawRequest(`${run.url}/nowhere`, { method: "OPTIONS", headers: { Origin: "http://127.0.0.1:3200" } })).status).toBe(404);
  });
});

describe("POST /v1/checkout/session", () => {
  it("returns the order summary for the right key and amount", async () => {
    const order = await newOrder();
    const result = await browserPost(run.url, "/v1/checkout/session", checkoutBody(order));
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      order: { id: order.id, amount: 75_000, currency: "INR", status: "created", receipt: "rcpt_checkout" },
      test_mode: true,
    });
  });

  it.each([
    [{ key_id: "rzp_test_WRONGkey0000001" }, 401, "The api key provided is invalid"],
    [{ key_id: "" }, 400, "No key passed: options.key is required"],
    [{ amount: 75_100 }, 400, "The amount (75100) does not match the order amount (75000)."],
    [{ currency: "USD" }, 400, "The selected currency is invalid. The simulator supports INR only."],
    [{ order_id: "" }, 400, "The order_id field is required. The simulator only supports payments for orders."],
    [{ order_id: "order_Unknown0000001" }, 400, "The id provided does not exist"],
  ])("refuses %j", async (overrides, status, description) => {
    const order = await newOrder();
    const result = await browserPost(run.url, "/v1/checkout/session", checkoutBody(order, overrides));
    expect(result.status).toBe(status);
    expect(errorOf(result).description).toBe(description);
  });

  it("accepts a digit-only string amount (as options.amount often is) and refuses a paid order", async () => {
    const order = await newOrder();
    expect((await browserPost(run.url, "/v1/checkout/session", checkoutBody(order, { amount: "75000" }))).status).toBe(200);
    await pay(run.url, order, "success");
    const paid = await browserPost(run.url, "/v1/checkout/session", checkoutBody(order));
    expect(paid.status).toBe(400);
    expect(errorOf(paid).description).toBe("This order has already been paid");
  });
});

describe("POST /v1/checkout/pay", () => {
  it("success: a signature that verifies independently and with the razorpay SDK", async () => {
    const order = await newOrder();
    const result = await pay(run.url, order, "success");
    expect(result.status).toBe(200);
    const response = result.body as { outcome: string; razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
    expect(response.outcome).toBe("success");
    expect(response.razorpay_order_id).toBe(order.id);
    expect(response.razorpay_payment_id).toMatch(/^pay_[A-Za-z0-9]{14}$/);
    expect(response.razorpay_signature).toBe(independentHmac(E2E_RAZORPAY_KEY_SECRET, `${order.id}|${response.razorpay_payment_id}`));
    expect(
      validatePaymentVerification({ order_id: order.id, payment_id: response.razorpay_payment_id }, response.razorpay_signature, E2E_RAZORPAY_KEY_SECRET),
    ).toBe(true);
    expect(await run.client.getPayment(response.razorpay_payment_id)).toMatchObject({ status: "captured" });
  });

  it("fail: Razorpay's payment.failed error shape, a failed payment and a payment.failed webhook", async () => {
    const order = await newOrder();
    const result = await pay(run.url, order, "fail");
    expect(result.status).toBe(200);
    const { error } = result.body as { error: { metadata: { payment_id: string } } };
    expect(error).toEqual({
      code: "BAD_REQUEST_ERROR",
      description: "Payment failed because the bank declined it (simulated failure).",
      source: "bank",
      step: "payment_authorization",
      reason: "payment_failed",
      metadata: { order_id: order.id, payment_id: expect.stringMatching(/^pay_[A-Za-z0-9]{14}$/) },
    });
    expect(await run.client.getPayment(error.metadata.payment_id)).toMatchObject({
      status: "failed",
      error_code: "BAD_REQUEST_ERROR",
      error_source: "bank",
      error_step: "payment_authorization",
      error_reason: "payment_failed",
    });
    const [webhook] = await run.receiver.waitForRequests(1);
    expect(JSON.parse(webhook?.rawBody ?? "{}")).toMatchObject({ event: "payment.failed", payload: { payment: { entity: { id: error.metadata.payment_id } } } });
    // The order can still be paid (the modal stays open for a retry).
    expect((await pay(run.url, order, "success")).status).toBe(200);
  });

  it("invalid_signature: a nonexistent payment id and a wrong signature; nothing stored, no webhook", async () => {
    const order = await newOrder();
    const result = await pay(run.url, order, "invalid_signature");
    const response = result.body as { razorpay_payment_id: string; razorpay_signature: string };
    expect(result.status).toBe(200);
    expect(response.razorpay_signature).toMatch(/^[0-9a-f]{64}$/);
    expect(response.razorpay_signature).not.toBe(independentHmac(E2E_RAZORPAY_KEY_SECRET, `${order.id}|${response.razorpay_payment_id}`));
    expect(validatePaymentVerification({ order_id: order.id, payment_id: response.razorpay_payment_id }, response.razorpay_signature, E2E_RAZORPAY_KEY_SECRET)).toBe(
      false,
    );
    await expect(run.client.getPayment(response.razorpay_payment_id)).rejects.toMatchObject({ status: 400 });
    await run.sim.idle();
    const state = await run.client.state({ orderId: order.id });
    expect(state.payments).toEqual([]);
    expect(state.events).toEqual([]);
    expect(state.orders[0]).toMatchObject({ status: "created", attempts: 0 });
    expect(run.receiver.requests).toHaveLength(0);
  });

  it("pending: a created payment, an attempted order, no webhook until the control endpoint completes it", async () => {
    const order = await newOrder();
    const result = await pay(run.url, order, "pending");
    const { payment_id: paymentId } = result.body as { payment_id: string };
    expect(result.body).toEqual({ outcome: "pending", payment_id: expect.stringMatching(/^pay_/) });
    expect(await run.client.getPayment(paymentId)).toMatchObject({ status: "created", captured: false });
    expect(await run.client.getOrder(order.id)).toMatchObject({ status: "attempted", attempts: 1 });
    await run.sim.idle();
    expect(run.receiver.requests).toHaveLength(0);

    expect(await run.client.completePayment(paymentId)).toMatchObject({ status: "captured", captured: true });
    const events = (await run.receiver.waitForRequests(3)).map((request) => (JSON.parse(request.rawBody) as { event: string }).event);
    expect(events).toEqual(["payment.authorized", "payment.captured", "order.paid"]);
    await expect(run.client.completePayment(paymentId)).rejects.toMatchObject({ status: 400 });
  });

  it("control endpoint fail: a pending payment fails with a payment.failed webhook", async () => {
    const order = await newOrder();
    const { payment_id: paymentId } = (await pay(run.url, order, "pending")).body as { payment_id: string };
    expect(await run.client.failPayment(paymentId, "Card expired (simulated).")).toMatchObject({ status: "failed", error_description: "Card expired (simulated)." });
    const [webhook] = await run.receiver.waitForRequests(1);
    expect(JSON.parse(webhook?.rawBody ?? "{}")).toMatchObject({ event: "payment.failed" });
    await expect(run.client.failPayment(paymentId)).rejects.toMatchObject({ status: 400 });
  });

  it("refuses an unknown outcome and records every attempt", async () => {
    const order = await newOrder();
    const unknown = await browserPost(run.url, "/v1/checkout/pay", { ...checkoutBody(order), outcome: "teleport" });
    expect(unknown.status).toBe(400);
    expect(errorOf(unknown).field).toBe("outcome");
    await browserPost(run.url, "/v1/checkout/session", checkoutBody(order, { key_id: "rzp_test_WRONGkey0000001" }));
    await pay(run.url, order, "invalid_signature");
    const { checkouts } = await run.client.state({ orderId: order.id });
    expect(checkouts.map((attempt) => [attempt.action, attempt.accepted])).toEqual([
      ["session", false],
      ["invalid_signature", true],
    ]);
  });
});

describe("GET /sim/test-page", () => {
  it("needs an order id", async () => {
    const result = await http(`${run.url}/sim/test-page`);
    expect(result.status).toBe(400);
    expect(errorOf(result).field).toBe("orderId");
  });

  it("builds Checkout options from the order and escapes query values", async () => {
    const order = await newOrder();
    const result = await http(`${run.url}/sim/test-page?orderId=${order.id}&description=${encodeURIComponent("</script><script>alert(1)</script>")}&escape=0`);
    expect(result.status).toBe(200);
    expect(result.headers.get("content-type")).toContain("text/html");
    expect(result.text).toContain('<script src="/v1/checkout.js"></script>');
    expect(result.text).toContain(`"key":"${E2E_RAZORPAY_KEY_ID}"`);
    expect(result.text).toContain('"amount":75000');
    expect(result.text).toContain('"modal":{"escape":false}');
    expect(result.text).not.toContain("</script><script>alert(1)");
    expect(result.text).toContain("\\u003c/script>\\u003cscript>alert(1)");
  });
});
