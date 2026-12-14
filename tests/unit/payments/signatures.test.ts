import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hmacSha256Hex, verifyPaymentSignature, verifyWebhookSignature } from "@/server/payments/razorpay";

/** Checkout and webhook signatures (§21): HMAC-SHA256, compared in constant time, malformed input refused. */

const KEY_SECRET = "fixture_key_secret_for_unit_tests";
const WEBHOOK_SECRET = "fixture_webhook_secret_for_unit_tests";

function independentHmac(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

describe("verifyPaymentSignature", () => {
  const input = { orderId: "order_TESTabc0000001", paymentId: "pay_TESTabc0000001" };
  const valid = independentHmac(KEY_SECRET, `${input.orderId}|${input.paymentId}`);

  it("accepts HMAC-SHA256(key_secret, order_id|payment_id)", () => {
    expect(hmacSha256Hex(KEY_SECRET, `${input.orderId}|${input.paymentId}`)).toBe(valid);
    expect(verifyPaymentSignature({ ...input, signature: valid }, KEY_SECRET)).toBe(true);
    expect(verifyPaymentSignature({ ...input, signature: valid.toUpperCase() }, KEY_SECRET)).toBe(true);
  });

  it("refuses another secret, another order or payment, and swapped ids", () => {
    expect(verifyPaymentSignature({ ...input, signature: valid }, "another_secret")).toBe(false);
    expect(verifyPaymentSignature({ ...input, orderId: "order_TESTabc0000002", signature: valid }, KEY_SECRET)).toBe(false);
    expect(verifyPaymentSignature({ ...input, paymentId: "pay_TESTabc0000002", signature: valid }, KEY_SECRET)).toBe(false);
    const swapped = independentHmac(KEY_SECRET, `${input.paymentId}|${input.orderId}`);
    expect(verifyPaymentSignature({ ...input, signature: swapped }, KEY_SECRET)).toBe(false);
  });

  it("refuses malformed signatures without throwing", () => {
    for (const signature of ["", "abc", "z".repeat(64), `${valid}00`, valid.slice(0, 63)]) {
      expect(verifyPaymentSignature({ ...input, signature }, KEY_SECRET), signature).toBe(false);
    }
    expect(verifyPaymentSignature({ ...input, signature: valid }, "")).toBe(false);
    expect(verifyPaymentSignature({ orderId: "", paymentId: input.paymentId, signature: valid }, KEY_SECRET)).toBe(false);
  });
});

describe("verifyWebhookSignature", () => {
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_1" } } } });
  const valid = independentHmac(WEBHOOK_SECRET, body);

  it("accepts HMAC-SHA256(webhook_secret, raw body)", () => {
    expect(verifyWebhookSignature(body, valid, WEBHOOK_SECRET)).toBe(true);
  });

  it("refuses a body that changed by one byte, a missing signature or a wrong secret", () => {
    expect(verifyWebhookSignature(`${body} `, valid, WEBHOOK_SECRET)).toBe(false);
    expect(verifyWebhookSignature(body, null, WEBHOOK_SECRET)).toBe(false);
    expect(verifyWebhookSignature(body, undefined, WEBHOOK_SECRET)).toBe(false);
    expect(verifyWebhookSignature(body, valid, "another_secret")).toBe(false);
    expect(verifyWebhookSignature(body, valid, "")).toBe(false);
  });
});
