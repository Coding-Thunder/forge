// What: Vitest tests of the simulator's webhooks and control endpoints: signatures over the raw body, event bodies, duplicates with one event id, manual mode and scoped flush, replay, forged events, delays, failed deliveries, scoped settings, validation, reset and state filters.
// Inputs: an in-process simulator on an ephemeral 127.0.0.1 port and local webhook receivers.
// Outputs: assertions on the requests the receivers got and on GET /sim/state.
import { validateWebhookSignature } from "razorpay/dist/utils/razorpay-utils";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { OrderEntity } from "../../e2e/razorpay-sim/state";
import type { WebhookBody } from "../../e2e/razorpay-sim/webhooks";
import { E2E_RAZORPAY_WEBHOOK_SECRET, SIM_ACCOUNT_ID } from "../../e2e/support/constants";
import type { ReceivedRequest } from "../../e2e/support/webhook-receiver";
import { startWebhookReceiver } from "../../e2e/support/webhook-receiver";
import { browserPost, errorOf, http, independentHmac, pay, startSimulator, type RunningSimulator } from "./sim-harness";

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
  run.receiver.setStatus(200);
});

function newOrder(): Promise<OrderEntity> {
  return run.client.createOrder({ amount: 30_000, receipt: "rcpt_webhooks" });
}

function bodyOf(request: ReceivedRequest): WebhookBody {
  return JSON.parse(request.rawBody) as WebhookBody;
}

function eventIdOf(request: ReceivedRequest): string {
  return String(request.headers["x-razorpay-event-id"]);
}

describe("delivery", () => {
  it("signs the exact raw body with the webhook secret and sends Razorpay's headers and event body", async () => {
    const order = await newOrder();
    const paid = (await pay(run.url, order, "success", { email: "Payer.Mixed@E2E.forge.test" })).body as { razorpay_payment_id: string };
    const requests = await run.receiver.waitForRequests(3);
    for (const request of requests) {
      const signature = String(request.headers["x-razorpay-signature"]);
      expect(signature).toBe(independentHmac(E2E_RAZORPAY_WEBHOOK_SECRET, request.rawBody));
      expect(validateWebhookSignature(request.rawBody, signature, E2E_RAZORPAY_WEBHOOK_SECRET)).toBe(true);
      // Any change to the bytes breaks the signature (the app must verify the raw body, not re-serialised JSON).
      expect(independentHmac(E2E_RAZORPAY_WEBHOOK_SECRET, JSON.stringify(JSON.parse(request.rawBody), null, 1))).not.toBe(signature);
      expect(request.method).toBe("POST");
      expect(request.path).toBe("/api/webhooks/razorpay");
      expect(request.headers["content-type"]).toBe("application/json");
      expect(request.headers["user-agent"]).toContain("Razorpay-Webhook");
      expect(eventIdOf(request)).toMatch(/^evt_[A-Za-z0-9]{14}$/);
    }
    const bodies = requests.map(bodyOf);
    expect(bodies.map((body) => [body.event, body.contains])).toEqual([
      ["payment.authorized", ["payment"]],
      ["payment.captured", ["payment"]],
      ["order.paid", ["payment", "order"]],
    ]);
    for (const body of bodies) {
      expect(body).toMatchObject({ entity: "event", account_id: SIM_ACCOUNT_ID, created_at: expect.any(Number) });
      expect(body.payload.payment?.entity).toMatchObject({ id: paid.razorpay_payment_id, order_id: order.id, email: "Payer.Mixed@E2E.forge.test" });
    }
    expect(bodies[2]?.payload.order?.entity).toMatchObject({ id: order.id, status: "paid", amount_paid: 30_000, amount_due: 0 });
    expect(new Set(requests.map(eventIdOf)).size).toBe(3);

    await run.sim.idle();
    const { events, deliveries } = await run.client.state({ orderId: order.id });
    expect(events.map((event) => event.id)).toEqual(requests.map(eventIdOf));
    expect(events.every((event) => event.status === "delivered" && event.deliveryCount === 1)).toBe(true);
    expect(events[0]?.email).toBe("payer.mixed@e2e.forge.test");
    expect(deliveries.map((delivery) => [delivery.kind, delivery.status, delivery.ok, delivery.signatureValid])).toEqual([
      ["initial", 200, true, true],
      ["initial", 200, true, true],
      ["initial", 200, true, true],
    ]);
  });

  it("sends duplicates with the same event id, body and signature", async () => {
    await run.client.configure({ duplicateDeliveries: 3 });
    const order = await newOrder();
    await pay(run.url, order, "fail");
    const requests = await run.receiver.waitForRequests(3);
    expect(new Set(requests.map(eventIdOf)).size).toBe(1);
    expect(new Set(requests.map((request) => request.rawBody)).size).toBe(1);
    expect(new Set(requests.map((request) => request.headers["x-razorpay-signature"])).size).toBe(1);
    await run.sim.idle();
    const { events, deliveries } = await run.client.state({ orderId: order.id });
    expect(events).toHaveLength(1);
    expect(events[0]?.deliveryCount).toBe(3);
    expect(deliveries.map((delivery) => delivery.kind)).toEqual(["initial", "duplicate", "duplicate"]);
  });

  it("waits webhookDelayMs before the first delivery", async () => {
    await run.client.configure({ webhookDelayMs: 300 });
    const order = await newOrder();
    const started = Date.now();
    await pay(run.url, order, "fail");
    const [first] = await run.receiver.waitForRequests(1);
    expect((first?.receivedAt ?? 0) - started).toBeGreaterThanOrEqual(290);
  });

  it("keeps each order's events in order without making other orders wait", async () => {
    const slow = await newOrder();
    const fast = await newOrder();
    await run.client.configure({ scope: { orderId: slow.id }, webhookDelayMs: 800 });
    await pay(run.url, slow, "success");
    await pay(run.url, fast, "success");
    const requests = await run.receiver.waitForRequests(6, { timeoutMs: 5_000 });
    const sequence = requests.map((request) => [bodyOf(request).payload.payment?.entity.order_id, bodyOf(request).event]);
    expect(sequence).toEqual([
      [fast.id, "payment.authorized"],
      [fast.id, "payment.captured"],
      [fast.id, "order.paid"],
      [slow.id, "payment.authorized"],
      [slow.id, "payment.captured"],
      [slow.id, "order.paid"],
    ]);
  });

  it("records failed deliveries (receiver errors and unreachable URLs); a replay can deliver later", async () => {
    run.receiver.setStatus(500);
    const order = await newOrder();
    await pay(run.url, order, "fail");
    await run.receiver.waitForRequests(1);
    await run.sim.idle();
    let state = await run.client.state({ orderId: order.id });
    expect(state.deliveries[0]).toMatchObject({ status: 500, ok: false, kind: "initial" });
    expect(state.events[0]).toMatchObject({ status: "failed", deliveryCount: 1 });

    run.receiver.setStatus(200);
    const replay = await run.client.replayWebhook(state.events[0]?.id ?? "");
    expect(replay).toMatchObject({ status: 200, ok: true, kind: "replay" });
    state = await run.client.state({ orderId: order.id });
    expect(state.events[0]).toMatchObject({ status: "delivered", deliveryCount: 2 });

    const closed = await startWebhookReceiver();
    const unreachableUrl = `${closed.url}/gone`;
    await closed.close();
    const other = await newOrder();
    await run.client.configure({ scope: { orderId: other.id }, webhookUrl: unreachableUrl });
    await pay(run.url, other, "fail");
    await run.sim.idle();
    const failed = await run.client.state({ orderId: other.id });
    expect(failed.deliveries[0]).toMatchObject({ url: unreachableUrl, status: null, ok: false });
    expect(failed.deliveries[0]?.error).toBeTruthy();
    expect(failed.events[0]?.status).toBe("failed");
  });
});

describe("manual mode, flush, replay and forged events", () => {
  it("queues events until a flush; a scoped flush only sends that order's events", async () => {
    await run.client.configure({ webhookMode: "manual" });
    const first = await newOrder();
    const second = await newOrder();
    await pay(run.url, first, "success");
    await pay(run.url, second, "fail");
    await run.sim.idle();
    expect(run.receiver.requests).toHaveLength(0);
    expect((await run.client.state()).events.map((event) => event.status)).toEqual(["queued", "queued", "queued", "queued"]);

    const flushed = await run.client.flushWebhooks({ orderId: second.id });
    expect(flushed.map((delivery) => [delivery.event, delivery.kind, delivery.status])).toEqual([["payment.failed", "flush", 200]]);
    expect(run.receiver.requests).toHaveLength(1);
    expect((await run.client.state({ orderId: first.id })).events.every((event) => event.status === "queued")).toBe(true);

    const rest = await run.client.flushWebhooks();
    expect(rest.map((delivery) => delivery.event)).toEqual(["payment.authorized", "payment.captured", "order.paid"]);
    expect(run.receiver.requests).toHaveLength(4);
    expect(await run.client.flushWebhooks()).toEqual([]);
  });

  it("replays an event with the same id, body and signature", async () => {
    const order = await newOrder();
    await pay(run.url, order, "fail");
    const [original] = await run.receiver.waitForRequests(1);
    const delivery = await run.client.replayWebhook(eventIdOf(original as ReceivedRequest));
    expect(delivery).toMatchObject({ kind: "replay", eventId: eventIdOf(original as ReceivedRequest), status: 200, signatureValid: true });
    const [, replayed] = await run.receiver.waitForRequests(2);
    expect(eventIdOf(replayed as ReceivedRequest)).toBe(eventIdOf(original as ReceivedRequest));
    expect(replayed?.rawBody).toBe(original?.rawBody);
    expect(replayed?.headers["x-razorpay-signature"]).toBe(original?.headers["x-razorpay-signature"]);

    const unknown = await browserPost(run.url, "/sim/webhooks/evt_Unknown00000001/replay", {});
    expect(unknown.status).toBe(400);
    expect(errorOf(unknown).description).toBe("The id provided does not exist");
  });

  it("forges events with a signature the webhook secret does not produce; they are deliveries, never events", async () => {
    const order = await newOrder();
    const { payment_id: paymentId } = (await pay(run.url, order, "pending")).body as { payment_id: string };
    const delivery = await run.client.forgeWebhook({ paymentId });
    expect(delivery).toMatchObject({ kind: "forged", signatureValid: false, status: 200, event: "payment.captured" });
    const [forged] = await run.receiver.waitForRequests(1);
    if (!forged) throw new Error("no forged request");
    expect(String(forged.headers["x-razorpay-signature"])).toMatch(/^[0-9a-f]{64}$/);
    expect(validateWebhookSignature(forged.rawBody, String(forged.headers["x-razorpay-signature"]), E2E_RAZORPAY_WEBHOOK_SECRET)).toBe(false);
    // The forged body claims a captured payment and a paid order; the real ones are unchanged.
    expect(bodyOf(forged)).toMatchObject({
      event: "payment.captured",
      payload: { payment: { entity: { id: paymentId, status: "captured" } }, order: { entity: { id: order.id, status: "paid" } } },
    });
    expect(await run.client.getPayment(paymentId)).toMatchObject({ status: "created" });
    expect((await run.client.state({ orderId: order.id })).events).toEqual([]);

    const custom = await run.client.forgeWebhook({ body: { event: "payment.captured", hello: "world" }, event: "custom.event" });
    expect(custom).toMatchObject({ kind: "forged", event: "custom.event" });
    const [, second] = await run.receiver.waitForRequests(2);
    expect(second?.rawBody).toBe(JSON.stringify({ event: "payment.captured", hello: "world" }));
  });
});

describe("settings", () => {
  it("applies the most specific scope: order over payer email over global; clear removes a scope", async () => {
    const byEmail = await startWebhookReceiver();
    const byOrder = await startWebhookReceiver();
    try {
      const order = await newOrder();
      const other = await newOrder();
      await run.client.configure({ scope: { email: "Scoped@E2E.forge.test" }, webhookUrl: `${byEmail.url}/hook`, duplicateDeliveries: 2 });
      await run.client.configure({ scope: { orderId: order.id }, webhookUrl: `${byOrder.url}/hook` });
      const view = await run.client.configure({ scope: { orderId: order.id }, webhookDelayMs: 0 });
      expect(view.overrides).toEqual([
        { scope: { email: "scoped@e2e.forge.test" }, settings: { webhookUrl: `${byEmail.url}/hook`, duplicateDeliveries: 2 } },
        { scope: { orderId: order.id }, settings: { webhookUrl: `${byOrder.url}/hook`, webhookDelayMs: 0 } },
      ]);

      await pay(run.url, order, "fail", { email: "scoped@e2e.forge.test" });
      await pay(run.url, other, "fail", { email: "scoped@e2e.forge.test" });
      await run.sim.idle();
      // Order scope: its URL, but the email scope's duplicates still apply underneath.
      expect(byOrder.requests).toHaveLength(2);
      expect(byEmail.requests).toHaveLength(2);
      expect(run.receiver.requests).toHaveLength(0);

      await run.client.clearScope({ email: "scoped@e2e.forge.test" });
      const third = await newOrder();
      await pay(run.url, third, "fail", { email: "scoped@e2e.forge.test" });
      await run.sim.idle();
      expect(run.receiver.requests).toHaveLength(1);
      expect((await run.client.configure({})).overrides).toHaveLength(1);
    } finally {
      await byEmail.close();
      await byOrder.close();
    }
  });

  it.each([
    [{ webhookMode: "sometimes" }, "webhookMode"],
    [{ duplicateDeliveries: 0 }, "duplicateDeliveries"],
    [{ duplicateDeliveries: 11 }, "duplicateDeliveries"],
    [{ duplicateDeliveries: 1.5 }, "duplicateDeliveries"],
    [{ webhookDelayMs: -1 }, "webhookDelayMs"],
    [{ webhookDelayMs: 120_001 }, "webhookDelayMs"],
    [{ webhookUrl: "ftp://127.0.0.1/hook" }, "webhookUrl"],
    [{ webhookUrl: "not a url" }, "webhookUrl"],
    [{ autoCapture: "yes" }, "autoCapture"],
    [{ clear: true }, "scope"],
  ])("rejects %j with a 400 on %s", async (body, field) => {
    const result = await browserPost(run.url, "/sim/config", body);
    expect(result.status).toBe(400);
    expect(errorOf(result).field).toBe(field);
  });

  it("POST /sim/reset clears all state and restores the startup settings", async () => {
    await run.client.configure({ webhookMode: "manual", duplicateDeliveries: 4, autoCapture: false, webhookDelayMs: 10 });
    const order = await newOrder();
    await run.client.configure({ scope: { orderId: order.id }, webhookDelayMs: 50 });
    await pay(run.url, order, "success");
    await run.client.reset();
    const state = await run.client.state();
    expect([state.orders, state.payments, state.refunds, state.checkouts, state.events, state.deliveries]).toEqual([[], [], [], [], [], []]);
    expect(state.config).toEqual({
      global: { webhookUrl: run.webhookUrl, webhookMode: "immediate", duplicateDeliveries: 1, webhookDelayMs: 0, autoCapture: true },
      overrides: [],
    });
    expect((await http(`${run.url}/sim/config`)).body).toEqual(state.config);
  });

  it("filters GET /sim/state by order, payment or payer email", async () => {
    const first = await newOrder();
    const second = await newOrder();
    const paid = (await pay(run.url, first, "success", { email: "first@e2e.forge.test" })).body as { razorpay_payment_id: string };
    await pay(run.url, second, "fail", { email: "second@e2e.forge.test" });
    await run.sim.idle();

    const byEmail = await run.client.state({ email: "FIRST@e2e.forge.test" });
    expect(byEmail.orders.map((order) => order.id)).toEqual([first.id]);
    expect(byEmail.payments.map((payment) => payment.id)).toEqual([paid.razorpay_payment_id]);
    expect(byEmail.events).toHaveLength(3);
    expect(byEmail.deliveries).toHaveLength(3);

    const byPayment = await run.client.state({ paymentId: paid.razorpay_payment_id });
    expect(byPayment.payments).toHaveLength(1);
    expect(byPayment.events.map((event) => event.event)).toEqual(["payment.authorized", "payment.captured", "order.paid"]);

    const byOrder = await run.client.state({ orderId: second.id });
    expect(byOrder.events.map((event) => event.event)).toEqual(["payment.failed"]);
    expect(byOrder.checkouts.map((attempt) => attempt.action)).toEqual(["fail"]);
    expect((await run.client.state()).orders).toHaveLength(2);
  });
});
