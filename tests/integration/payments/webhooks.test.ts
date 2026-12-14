import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/razorpay/route";
import { resetEnvCache } from "@/lib/env";
import { getMembership } from "@/server/billing/entitlements";
import { InvoiceModel } from "@/server/models/invoice";
import { TransactionModel } from "@/server/models/transaction";
import { WebhookEventModel } from "@/server/models/webhook-event";
import { hmacSha256Hex } from "@/server/payments/razorpay";
import { listWebhookEvents } from "@/server/services/admin/payments";
import { createMembershipOrder } from "@/server/services/billing/membership";
import { actorFromUser, createActor, createAdminUser, createTransaction } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { startBillingSimulator, TEST_WEBHOOK_SECRET, type BillingSimulator } from "../billing/razorpay-harness";

/**
 * POST /api/webhooks/razorpay (§21): signature over the raw body, 400 for a
 * missing or bad signature, idempotent per event id, unknown events ignored,
 * and never an unhandled exception.
 */

setupTestDatabase();

let simulator: BillingSimulator;

beforeAll(async () => {
  simulator = await startBillingSimulator();
});

afterAll(async () => {
  await simulator.close();
});

beforeEach(() => {
  simulator.useTestKeys();
});

function webhookRequest(rawBody: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost:3000/api/webhooks/razorpay", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: rawBody,
  });
}

function signed(body: unknown, eventId = `evt_${Math.random().toString(36).slice(2, 16)}`) {
  const rawBody = JSON.stringify(body);
  return { rawBody, headers: { "x-razorpay-signature": hmacSha256Hex(TEST_WEBHOOK_SECRET, rawBody), "x-razorpay-event-id": eventId } };
}

describe("POST /api/webhooks/razorpay", () => {
  it("rejects a missing or invalid signature with 400 and records nothing", async () => {
    const body = JSON.stringify({ event: "payment.captured", payload: {} });
    const missing = await POST(webhookRequest(body));
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "invalid_signature" });

    const wrong = await POST(webhookRequest(body, { "x-razorpay-signature": hmacSha256Hex("not-the-webhook-secret", body) }));
    expect(wrong.status).toBe(400);
    expect(await WebhookEventModel.countDocuments({})).toBe(0);
  });

  it("verifies the exact raw bytes: a re-serialised body fails", async () => {
    const { rawBody, headers } = signed({ event: "payment.captured", payload: {} });
    const reformatted = JSON.stringify(JSON.parse(rawBody), null, 2);
    expect((await POST(webhookRequest(reformatted, headers))).status).toBe(400);
  });

  it("answers 400 for a signed body that is not a Razorpay event", async () => {
    const rawBody = "not json";
    const response = await POST(webhookRequest(rawBody, { "x-razorpay-signature": hmacSha256Hex(TEST_WEBHOOK_SECRET, rawBody) }));
    expect(response.status).toBe(400);
  });

  it("refuses oversized bodies", async () => {
    const response = await POST(webhookRequest("x", { "content-length": String(2 * 1024 * 1024) }));
    expect(response.status).toBe(413);
  });

  it("records unknown events as IGNORED", async () => {
    const { rawBody, headers } = signed({ event: "payment.dispute.created", payload: {} }, "evt_UNKNOWN0000001");
    const response = await POST(webhookRequest(rawBody, headers));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, status: "IGNORED" });
    expect(await WebhookEventModel.findOne({ eventId: "evt_UNKNOWN0000001" }).lean()).toMatchObject({ status: "IGNORED" });
  });

  it("ignores events for orders FORGE does not know", async () => {
    const { rawBody, headers } = signed({
      event: "payment.captured",
      payload: { payment: { entity: { id: "pay_UNKNOWN0000001", order_id: "order_UNKNOWN000001", status: "captured" } } },
    });
    const response = await POST(webhookRequest(rawBody, headers));
    expect(await response.json()).toEqual({ received: true, status: "IGNORED" });
  });

  it("answers 503 while Razorpay is not configured", async () => {
    vi.unstubAllEnvs();
    resetEnvCache();
    const { rawBody, headers } = signed({ event: "payment.captured", payload: {} });
    expect((await POST(webhookRequest(rawBody, headers))).status).toBe(503);
  });

  it("activates a membership from signed simulator events, once", async () => {
    const { actor } = await createActor({ role: "CLIENT", membership: "none" });
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId);
    for (const event of simulator.events(order.orderId)) {
      const response = await POST(
        webhookRequest(event.rawBody, { "x-razorpay-signature": event.signature, "x-razorpay-event-id": event.id }),
      );
      expect(response.status).toBe(200);
    }
    const captured = simulator.events(order.orderId).find((event) => event.event === "payment.captured");
    if (!captured) throw new Error("no payment.captured event");
    const replay = await POST(webhookRequest(captured.rawBody, { "x-razorpay-signature": captured.signature, "x-razorpay-event-id": captured.id }));
    expect(await replay.json()).toEqual({ received: true, duplicate: true });
    expect((await getMembership({ id: actor.id, role: "CLIENT", isDemo: false })).status).toBe("ACTIVE");
  });

  it("counts repeat deliveries of a known event without handling them again", async () => {
    const { actor, user } = await createActor({ role: "FREELANCER", membership: "none" });
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId);
    const captured = simulator.events(order.orderId).find((event) => event.event === "payment.captured");
    if (!captured) throw new Error("no payment.captured event");

    expect(await simulator.deliver(captured)).toEqual({ status: 200, body: { received: true, status: "PROCESSED" } });
    const first = await WebhookEventModel.findOne({ eventId: captured.id }).lean();
    expect(first).toMatchObject({ status: "PROCESSED", duplicateCount: 0, lastDuplicateAt: null });
    const fulfilSpy = vi.spyOn(TransactionModel, "findOneAndUpdate");

    for (let i = 0; i < 3; i += 1) {
      expect(await simulator.deliver(captured)).toEqual({ status: 200, body: { received: true, duplicate: true } });
    }

    const repeated = await WebhookEventModel.findOne({ eventId: captured.id }).lean();
    expect(repeated).toMatchObject({ status: "PROCESSED", duplicateCount: 3 });
    expect(repeated?.lastDuplicateAt).toBeInstanceOf(Date);
    expect(repeated?.processedAt).toEqual(first?.processedAt);
    expect(await WebhookEventModel.countDocuments({ eventId: captured.id })).toBe(1);
    // Not handled again: no claim of the payment, no second period or invoice.
    expect(fulfilSpy).not.toHaveBeenCalled();
    expect(await InvoiceModel.countDocuments({ user: user._id })).toBe(1);

    // /admin/payments shows the count on the event's row.
    const admin = actorFromUser(await createAdminUser());
    const events = await listWebhookEvents(admin, undefined, { page: 1, pageSize: 20 });
    expect(events.items.find((item) => item.eventId === captured.id)).toMatchObject({
      duplicateCount: 3,
      lastDuplicateAt: repeated?.lastDuplicateAt?.toISOString(),
    });
  });

  it("marks a checkout FAILED from payment.failed and grants nothing", async () => {
    const { actor } = await createActor({ role: "FREELANCER", membership: "none" });
    const order = await createMembershipOrder(actor, { plan: "MONTHLY" });
    await simulator.pay(order.orderId, "fail");
    const failed = simulator.events(order.orderId).find((event) => event.event === "payment.failed");
    if (!failed) throw new Error("no payment.failed event");
    const response = await simulator.deliver(failed);
    expect(response).toEqual({ status: 200, body: { received: true, status: "PROCESSED" } });
    const tx = await TransactionModel.findById(order.transactionId).lean();
    expect(tx?.status).toBe("FAILED");
    expect(tx?.failureReason).toContain("declined");
    expect((await getMembership({ id: actor.id, role: "FREELANCER", isDemo: false })).status).toBe("FAILED");
  });

  it("never fulfils a transaction recorded in the other Razorpay environment", async () => {
    const { user } = await createActor({ role: "FREELANCER", membership: "none" });
    const live = await createTransaction({
      user: user._id,
      status: "CREATED",
      environment: "LIVE",
      razorpayOrderId: "order_LIVEonly000001",
      razorpayPaymentId: null,
      capturedAt: null,
      signatureVerifiedAt: null,
      membership: { plan: "MONTHLY", introApplied: false },
    });
    const { rawBody, headers } = signed({
      event: "payment.captured",
      payload: { payment: { entity: { id: "pay_LIVEonly0000001", order_id: "order_LIVEonly000001", status: "captured" } } },
    });
    const response = await POST(webhookRequest(rawBody, headers));
    expect(await response.json()).toEqual({ received: true, status: "IGNORED" });
    expect((await TransactionModel.findById(live._id).lean())?.status).toBe("CREATED");
  });
});
