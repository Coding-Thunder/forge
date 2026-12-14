import "server-only";
import { z } from "zod";
import { LIMITS } from "@/lib/domain/limits";
import { razorpayConfig } from "@/lib/env";
import { isDuplicateKeyError } from "@/server/actions/_lib/errors";
import { connectDB } from "@/server/db/connect";
import { DatabaseUnavailableError, isAppError } from "@/server/errors";
import { logger } from "@/server/logger";
import { WebhookEventModel } from "@/server/models/webhook-event";
import { RazorpayApiError, verifyWebhookSignature } from "@/server/payments/razorpay";
import { sha256Hex } from "@/server/security/crypto";
import { cleanFailureReason } from "@/server/services/billing/shared";
import { fulfilOrder, markPaymentFailed } from "./fulfilment";
import { recordProviderRefund } from "./refunds";

/**
 * Razorpay webhooks (docs/ARCHITECTURE.md §21), behind POST
 * /api/webhooks/razorpay:
 * - the X-Razorpay-Signature header must be the hex HMAC-SHA256 of the exact
 *   raw body with the webhook secret (timing-safe); otherwise 400 and nothing
 *   changes;
 * - events are deduplicated on X-Razorpay-Event-Id through `webhookEvents`
 *   (unique): a delivery already handled (or being handled) answers 200 and is
 *   only counted on the event (`duplicateCount`, `lastDuplicateAt`); one that
 *   failed with a temporary error is handled again on Razorpay's retry;
 * - payment.authorized, payment.captured and order.paid fulfil through the
 *   same idempotent `fulfilOrder` as Checkout; payment.failed marks the
 *   checkout FAILED; refund.processed records the refund; anything else is
 *   IGNORED. Every error is caught: temporary ones answer 500 (Razorpay
 *   retries), permanent ones are recorded as FAILED and answer 200.
 */

export const WEBHOOK_MAX_BODY_BYTES = 1024 * 1024;
/** A delivery stuck "in progress" this long (a crash mid-way) may be handled again. */
const STUCK_AFTER_MS = 5 * 60 * 1000;

export interface WebhookResponse {
  status: number;
  body: Record<string, unknown>;
}

const entityId = z.string().min(1).max(64);

const webhookBodySchema = z.object({
  event: z.string().min(1).max(LIMITS.webhookEvent.eventMax),
  payload: z
    .object({
      payment: z
        .object({
          entity: z.object({
            id: entityId,
            order_id: z.string().max(64).nullish(),
            status: z.string().nullish(),
            error_description: z.string().nullish(),
            error_reason: z.string().nullish(),
          }),
        })
        .optional(),
      order: z.object({ entity: z.object({ id: entityId }) }).optional(),
      refund: z
        .object({
          entity: z.object({ id: entityId, payment_id: entityId, amount: z.number().int().min(1), status: z.string().nullish() }),
        })
        .optional(),
    })
    .default({}),
});
type WebhookBody = z.infer<typeof webhookBodySchema>;

type HandledStatus = "PROCESSED" | "IGNORED";

async function dispatch(body: WebhookBody): Promise<{ status: HandledStatus; detail: string | null }> {
  const payment = body.payload.payment?.entity;
  switch (body.event) {
    case "payment.authorized":
    case "payment.captured": {
      if (!payment?.order_id) return { status: "IGNORED", detail: "payment_without_order" };
      const outcome = await fulfilOrder(payment.order_id, payment.id, "WEBHOOK");
      return { status: outcome.status === "IGNORED" ? "IGNORED" : "PROCESSED", detail: outcome.reason ?? outcome.status };
    }
    case "order.paid": {
      const orderId = body.payload.order?.entity.id ?? payment?.order_id ?? null;
      if (!orderId || !payment) return { status: "IGNORED", detail: "order_without_payment" };
      const outcome = await fulfilOrder(orderId, payment.id, "WEBHOOK");
      return { status: outcome.status === "IGNORED" ? "IGNORED" : "PROCESSED", detail: outcome.reason ?? outcome.status };
    }
    case "payment.failed": {
      if (!payment?.order_id) return { status: "IGNORED", detail: "payment_without_order" };
      const reason = cleanFailureReason(payment.error_description ?? payment.error_reason ?? null);
      const marked = await markPaymentFailed(payment.order_id, reason, { notifyUser: true });
      return { status: marked.changed ? "PROCESSED" : "IGNORED", detail: marked.changed ? "marked_failed" : "not_open" };
    }
    case "refund.processed": {
      const refund = body.payload.refund?.entity;
      if (!refund) return { status: "IGNORED", detail: "missing_refund" };
      const recorded = await recordProviderRefund({ id: refund.id, paymentId: refund.payment_id, amount: refund.amount });
      return { status: recorded ? "PROCESSED" : "IGNORED", detail: recorded ? "refund_recorded" : "nothing_to_record" };
    }
    default:
      return { status: "IGNORED", detail: "unhandled_event" };
  }
}

/**
 * Claims the delivery: true when this call should handle it, false for a
 * duplicate. A duplicate is only counted (`duplicateCount`, `lastDuplicateAt`)
 * and never handled again.
 */
async function claimEvent(eventId: string, event: string, payloadHash: string): Promise<boolean> {
  const now = new Date();
  try {
    await WebhookEventModel.create({ provider: "RAZORPAY", eventId, event, receivedAt: now, payloadHash });
    return true;
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
  }
  const reclaimed = await WebhookEventModel.findOneAndUpdate(
    {
      eventId,
      $or: [{ status: "FAILED" }, { status: null, receivedAt: { $lt: new Date(now.getTime() - STUCK_AFTER_MS) } }],
    },
    { $set: { status: null, error: null, processedAt: null, receivedAt: now } },
    { returnDocument: "after" },
  ).lean();
  if (reclaimed) return true;
  await WebhookEventModel.updateOne({ eventId }, { $inc: { duplicateCount: 1 }, $set: { lastDuplicateAt: now } });
  return false;
}

async function finishEvent(eventId: string, status: "PROCESSED" | "IGNORED" | "FAILED", detail: string | null): Promise<void> {
  await WebhookEventModel.updateOne(
    { eventId },
    { $set: { status, processedAt: new Date(), error: status === "FAILED" ? (detail ?? "failed").slice(0, LIMITS.webhookEvent.errorMax) : null } },
  );
}

function isTransient(error: unknown): boolean {
  if (error instanceof RazorpayApiError) return error.transient;
  if (error instanceof DatabaseUnavailableError) return true;
  return !isAppError(error);
}

/** Handles one webhook delivery (see the module comment). Never throws. */
export async function handleRazorpayWebhook(input: {
  rawBody: string;
  signature: string | null;
  eventId: string | null;
}): Promise<WebhookResponse> {
  const config = razorpayConfig();
  if (!config) {
    logger.warn("webhooks.razorpay_not_configured", {});
    return { status: 503, body: { error: "payments_not_configured" } };
  }
  if (!verifyWebhookSignature(input.rawBody, input.signature, config.webhookSecret)) {
    logger.warn("webhooks.razorpay_invalid_signature", { hasSignature: Boolean(input.signature) });
    return { status: 400, body: { error: "invalid_signature" } };
  }
  let json: unknown;
  try {
    json = JSON.parse(input.rawBody);
  } catch {
    return { status: 400, body: { error: "invalid_body" } };
  }
  const parsed = webhookBodySchema.safeParse(json);
  if (!parsed.success) {
    logger.warn("webhooks.razorpay_unexpected_body", { fields: parsed.error.issues.map((issue) => issue.path.join(".")).slice(0, 5) });
    return { status: 400, body: { error: "invalid_body" } };
  }

  const payloadHash = sha256Hex(input.rawBody);
  const headerId = input.eventId?.trim() ?? "";
  const eventId = /^[A-Za-z0-9_.:-]{1,128}$/.test(headerId) ? headerId : `body_${payloadHash.slice(0, 48)}`;
  const event = parsed.data.event;

  try {
    await connectDB();
    if (!(await claimEvent(eventId, event, payloadHash))) {
      return { status: 200, body: { received: true, duplicate: true } };
    }
  } catch (error) {
    logger.error("webhooks.razorpay_record_failed", { eventId, event, error });
    return { status: 500, body: { error: "temporarily_unavailable" } };
  }

  try {
    const handled = await dispatch(parsed.data);
    await finishEvent(eventId, handled.status, handled.detail);
    logger.info("webhooks.razorpay_handled", { eventId, event, status: handled.status, detail: handled.detail });
    return { status: 200, body: { received: true, status: handled.status } };
  } catch (error) {
    const transient = isTransient(error);
    const detail = isAppError(error) ? `${error.code}: ${error.message}` : "Unexpected error";
    logger.error("webhooks.razorpay_failed", { eventId, event, transient, error });
    try {
      await finishEvent(eventId, "FAILED", detail);
    } catch (recordError) {
      logger.error("webhooks.razorpay_record_failed", { eventId, event, error: recordError });
    }
    return transient
      ? { status: 500, body: { error: "temporarily_unavailable" } }
      : { status: 200, body: { received: true, status: "FAILED" } };
  }
}
