import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { POST as upload } from "@/app/api/uploads/route";
import { POST as razorpayWebhook } from "@/app/api/webhooks/razorpay/route";
import { resetEnvCache } from "@/lib/env";
import { FileModel } from "@/server/models/file";
import { WebhookEventModel } from "@/server/models/webhook-event";
import { hmacSha256Hex } from "@/server/payments/razorpay";
import { WEBHOOK_MAX_BODY_BYTES } from "@/server/services/payments/webhooks";
import { MAX_UPLOAD_BYTES } from "@/server/storage";
import { setupTestDatabase } from "../../helpers/db";
import { PNG_BYTES } from "../../unit/auth/file-fixtures";
import { createPasswordUser, requestFrom, signIn } from "../auth/helpers";

/**
 * The two routes that read a whole request body (POST /api/uploads and the
 * Razorpay webhook) cap it while it streams in. A body sent without a
 * Content-Length (chunked transfer) must not make the server buffer more than
 * the route accepts: before the cap, an anonymous webhook POST or a signed-in
 * upload could stream gigabytes into memory.
 */

setupTestDatabase();

const ORIGIN = "http://localhost:3000";
const CHUNK_BYTES = 64 * 1024;
/** What the stream may produce beyond what the server reads (one queued chunk, plus margin). */
const PULL_SLACK_BYTES = 4 * CHUNK_BYTES;
const BOUNDARY = "----forge-body-limit-test";
const encoder = new TextEncoder();

/** Fixture test-mode values only (never real credentials). */
const FIXTURE_WEBHOOK_SECRET = "fixture-webhook-secret-body-limits";

function useFixtureTestKeys(): void {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_BodyLimitFixture");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "fixture-key-secret-body-limits");
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", FIXTURE_WEBHOOK_SECRET);
  resetEnvCache();
}

interface StreamedBody {
  stream: ReadableStream<Uint8Array>;
  /** Bytes the server has pulled from the stream so far. */
  pulled: () => number;
}

/** A body streamed in chunks with no Content-Length: `head`, then `fillBytes` filler bytes, then `tail`. */
function streamedBody(parts: { head?: Uint8Array; fillBytes?: number; tail?: Uint8Array }): StreamedBody {
  const queue: Uint8Array[] = parts.head ? [parts.head] : [];
  let fill = parts.fillBytes ?? 0;
  let tail = parts.tail ?? null;
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      let chunk = queue.shift() ?? null;
      if (!chunk && fill > 0) {
        const size = Math.min(CHUNK_BYTES, fill);
        fill -= size;
        chunk = new Uint8Array(size).fill(0x61);
      }
      if (!chunk && tail) {
        chunk = tail;
        tail = null;
      }
      if (!chunk) {
        controller.close();
        return;
      }
      pulled += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  return { stream, pulled: () => pulled };
}

type NextRequestInit = NonNullable<ConstructorParameters<typeof NextRequest>[1]>;

function streamedRequest(path: string, body: StreamedBody, headers: Record<string, string>): NextRequest {
  // A stream body needs `duplex: "half"`; it is sent without a Content-Length.
  const init: NextRequestInit & { duplex: "half" } = { method: "POST", headers, body: body.stream, duplex: "half" };
  return new NextRequest(`${ORIGIN}${path}`, init);
}

function multipartHead(purpose: string, fileName: string, mimeType: string): Uint8Array {
  return encoder.encode(
    `--${BOUNDARY}\r\nContent-Disposition: form-data; name="purpose"\r\n\r\n${purpose}\r\n` +
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
  );
}

const MULTIPART_TAIL = encoder.encode(`\r\n--${BOUNDARY}--\r\n`);

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

async function signedInMember(): Promise<void> {
  const user = await createPasswordUser({ role: "FREELANCER", membership: "active" });
  await signIn(user.email);
  requestFrom("198.51.100.120");
}

describe("POST /api/webhooks/razorpay body cap", () => {
  it("stops reading a chunked body as soon as it passes the limit and answers 413", async () => {
    useFixtureTestKeys();
    const body = streamedBody({ fillBytes: 8 * 1024 * 1024 });
    const response = await razorpayWebhook(
      streamedRequest("/api/webhooks/razorpay", body, { "content-type": "application/json", "x-razorpay-signature": "0".repeat(64) }),
    );
    expect(response.status).toBe(413);
    expect(body.pulled()).toBeLessThanOrEqual(WEBHOOK_MAX_BODY_BYTES + PULL_SLACK_BYTES);
    expect(await WebhookEventModel.countDocuments({})).toBe(0);
  });

  it("still verifies and records a signed event that arrives in chunks", async () => {
    useFixtureTestKeys();
    const rawBody = JSON.stringify({ event: "payment.dispute.created", payload: {} });
    const bytes = encoder.encode(rawBody);
    const half = Math.floor(bytes.byteLength / 2);
    const body = streamedBody({ head: bytes.slice(0, half), tail: bytes.slice(half) });
    const response = await razorpayWebhook(
      streamedRequest("/api/webhooks/razorpay", body, {
        "content-type": "application/json",
        "x-razorpay-signature": hmacSha256Hex(FIXTURE_WEBHOOK_SECRET, rawBody),
        "x-razorpay-event-id": "evt_CHUNKED00000001",
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, status: "IGNORED" });
    expect(await WebhookEventModel.countDocuments({ eventId: "evt_CHUNKED00000001" })).toBe(1);
  });
});

describe("POST /api/uploads body cap", () => {
  it("stops reading a chunked upload as soon as it passes the limit and answers 413", async () => {
    await signedInMember();
    const body = streamedBody({
      head: multipartHead("JOB_ATTACHMENT", "brief.pdf", "application/pdf"),
      fillBytes: MAX_UPLOAD_BYTES + 4 * 1024 * 1024,
      tail: MULTIPART_TAIL,
    });
    const response = await upload(
      streamedRequest("/api/uploads", body, { origin: ORIGIN, "content-type": `multipart/form-data; boundary=${BOUNDARY}` }),
    );
    expect(response.status).toBe(413);
    expect(body.pulled()).toBeLessThanOrEqual(MAX_UPLOAD_BYTES + 64 * 1024 + PULL_SLACK_BYTES);
    expect(await FileModel.countDocuments({})).toBe(0);
  });

  it("still stores a small file that arrives in chunks", async () => {
    await signedInMember();
    const body = streamedBody({ head: concat(multipartHead("AVATAR", "picture.png", "image/png"), PNG_BYTES), tail: MULTIPART_TAIL });
    const response = await upload(
      streamedRequest("/api/uploads", body, { origin: ORIGIN, "content-type": `multipart/form-data; boundary=${BOUNDARY}` }),
    );
    expect(response.status).toBe(201);
    expect(await FileModel.countDocuments({})).toBe(1);
  });
});
