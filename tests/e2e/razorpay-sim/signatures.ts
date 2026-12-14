// What: Razorpay signature helpers for the simulator (Checkout payment signatures and webhook signatures), exactly as Razorpay documents them.
// Inputs: secrets (fixture test secrets only), order/payment ids, raw webhook bodies.
// Outputs: lowercase hex HMAC-SHA256 signatures; constant-time comparisons; deliberately wrong signatures for negative tests.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Lowercase hex HMAC-SHA256 of `data` with `secret`. */
export function hmacSha256Hex(secret: string, data: string | Buffer): string {
  return createHmac("sha256", secret).update(data).digest("hex");
}

/**
 * Standard Checkout signature handed to `options.handler`:
 * hex HMAC-SHA256(key_secret, order_id + "|" + payment_id).
 */
export function checkoutSignature(keySecret: string, orderId: string, paymentId: string): string {
  return hmacSha256Hex(keySecret, `${orderId}|${paymentId}`);
}

/** `X-Razorpay-Signature`: hex HMAC-SHA256(webhook_secret, exact raw request body). */
export function webhookSignature(webhookSecret: string, rawBody: string | Buffer): string {
  return hmacSha256Hex(webhookSecret, rawBody);
}

/** Constant-time comparison of two hex signatures (false for different lengths). */
export function signaturesMatch(expected: string, received: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyCheckoutSignature(keySecret: string, orderId: string, paymentId: string, signature: string): boolean {
  return signaturesMatch(checkoutSignature(keySecret, orderId, paymentId), signature);
}

export function verifyWebhookSignature(webhookSecret: string, rawBody: string | Buffer, signature: string): boolean {
  return signaturesMatch(webhookSignature(webhookSecret, rawBody), signature);
}

/**
 * A well-formed (64 hex characters) signature made with a random secret, so it
 * never verifies with the real one. Used for "Pay with invalid signature" and
 * forged webhooks.
 */
export function forgedSignature(data: string | Buffer): string {
  return hmacSha256Hex(`forged-${randomBytes(16).toString("hex")}`, data);
}
