import { NextResponse, type NextRequest } from "next/server";
import { logger } from "@/server/logger";
import { handleRazorpayWebhook, WEBHOOK_MAX_BODY_BYTES } from "@/server/services/payments/webhooks";

/**
 * POST /api/webhooks/razorpay (docs/ARCHITECTURE.md §21). Authenticated by
 * the X-Razorpay-Signature header over the exact raw body (no session, no
 * membership: Razorpay calls it). Missing or invalid signature → 400 and
 * nothing changes; a delivery already handled → 200 with no effect.
 */

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > WEBHOOK_MAX_BODY_BYTES) {
      return NextResponse.json({ error: "payload_too_large" }, { status: 413, headers: NO_STORE });
    }
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > WEBHOOK_MAX_BODY_BYTES) {
      return NextResponse.json({ error: "payload_too_large" }, { status: 413, headers: NO_STORE });
    }
    const outcome = await handleRazorpayWebhook({
      rawBody,
      signature: request.headers.get("x-razorpay-signature"),
      eventId: request.headers.get("x-razorpay-event-id"),
    });
    return NextResponse.json(outcome.body, { status: outcome.status, headers: NO_STORE });
  } catch (error) {
    logger.error("webhooks.razorpay_unhandled", { error });
    return NextResponse.json({ error: "temporarily_unavailable" }, { status: 500, headers: NO_STORE });
  }
}
