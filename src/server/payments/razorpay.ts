import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { razorpayConfig, type RazorpayConfig } from "@/lib/env";
import { AppError, PaymentsNotConfiguredError } from "@/server/errors";
import { logger } from "@/server/logger";

/**
 * Razorpay provider boundary (docs/ARCHITECTURE.md §21). The only module that
 * talks to Razorpay: the REST API with `fetch` and HTTP Basic auth (key id and
 * secret) at `razorpayConfig().apiBaseUrl`, plus the two signature checks.
 *
 * - Every response is validated with Zod; unexpected shapes are errors.
 * - Every request has a timeout; network failures, timeouts and provider
 *   errors become `RazorpayApiError` (an AppError with a safe message).
 * - Secrets, signatures and personal data (email, contact, card details) are
 *   never logged; logs carry the method, the path template, the HTTP status
 *   and Razorpay's error code only.
 * - Services call the API through `razorpayApi`, so tests can replace one
 *   call with `vi.spyOn(razorpayApi, "fetchPayment")` (or stub `fetch`).
 */

export const RAZORPAY_REQUEST_TIMEOUT_MS = 15_000;

export type RazorpayFailureKind =
  | "network"
  | "timeout"
  | "authentication"
  | "rejected"
  | "not_found"
  | "provider"
  | "invalid_response";

const FAILURE_MESSAGES: Record<RazorpayFailureKind, string> = {
  network: "The payment provider could not be reached. Try again in a moment.",
  timeout: "The payment provider took too long to answer. Try again in a moment.",
  authentication: "Payments are temporarily unavailable. Try again later.",
  rejected: "The payment provider declined this request. Try again or contact support.",
  not_found: "The payment provider has no record of this payment.",
  provider: "The payment provider had a problem. Try again in a moment.",
  invalid_response: "The payment provider sent an unexpected answer. Try again in a moment.",
};

/** A failed Razorpay API call. `kind` says why; the message is safe to show. */
export class RazorpayApiError extends AppError {
  readonly kind: RazorpayFailureKind;
  /** Razorpay's HTTP status, or null for network failures and timeouts. */
  readonly httpStatus: number | null;
  /** Razorpay's `error.code` (for example BAD_REQUEST_ERROR), when it sent one. */
  readonly providerCode: string | null;
  /** Razorpay's `error.description`, for logs and operator tools; never shown to users. */
  readonly providerDescription: string | null;

  constructor(
    kind: RazorpayFailureKind,
    details: { httpStatus?: number | null; providerCode?: string | null; providerDescription?: string | null; cause?: unknown } = {},
  ) {
    super(kind === "authentication" ? "PAYMENTS_NOT_CONFIGURED" : "INTERNAL", FAILURE_MESSAGES[kind], {
      status: kind === "authentication" ? 503 : 502,
      expose: true,
      cause: details.cause,
    });
    this.name = "RazorpayApiError";
    this.kind = kind;
    this.httpStatus = details.httpStatus ?? null;
    this.providerCode = details.providerCode ?? null;
    this.providerDescription = details.providerDescription ?? null;
  }

  /** Worth retrying later (network, timeout, provider-side failure). */
  get transient(): boolean {
    return this.kind === "network" || this.kind === "timeout" || this.kind === "provider";
  }
}

/* ---------- Entities ---------- */

/** Razorpay notes are a key-value object, or `[]` when empty; values become strings. */
const notesSchema = z
  .union([z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])), z.array(z.unknown())])
  .nullish()
  .transform((value): Record<string, string> => {
    if (!value || Array.isArray(value)) return {};
    const out: Record<string, string> = {};
    for (const [key, item] of Object.entries(value)) if (item !== null) out[key] = String(item);
    return out;
  });

const orderSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int(),
  amount_paid: z.number().int().optional(),
  amount_due: z.number().int().optional(),
  currency: z.string().min(1),
  receipt: z.string().nullish(),
  status: z.string().min(1),
  attempts: z.number().int().optional(),
  notes: notesSchema,
  created_at: z.number().optional(),
});
export type RazorpayOrder = z.infer<typeof orderSchema>;

export const RAZORPAY_PAYMENT_STATUSES = ["created", "authorized", "captured", "refunded", "failed"] as const;
export type RazorpayPaymentStatus = (typeof RAZORPAY_PAYMENT_STATUSES)[number];

const paymentSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int(),
  currency: z.string().min(1),
  status: z.enum(RAZORPAY_PAYMENT_STATUSES),
  order_id: z.string().nullish(),
  method: z.string().nullish(),
  captured: z.boolean().optional(),
  amount_refunded: z.number().int().optional(),
  refund_status: z.string().nullish(),
  error_code: z.string().nullish(),
  error_description: z.string().nullish(),
  error_reason: z.string().nullish(),
  notes: notesSchema,
  created_at: z.number().optional(),
});
export type RazorpayPayment = z.infer<typeof paymentSchema>;

const paymentCollectionSchema = z.object({
  count: z.number().int().optional(),
  items: z.array(paymentSchema),
});

const refundSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int(),
  currency: z.string().min(1),
  payment_id: z.string().min(1),
  status: z.string().min(1),
  notes: notesSchema,
  created_at: z.number().optional(),
});
export type RazorpayRefund = z.infer<typeof refundSchema>;

const orderCollectionSchema = z.object({
  count: z.number().int().optional(),
  items: z.array(z.unknown()),
});

const errorBodySchema = z.object({
  error: z.object({
    code: z.string().nullish(),
    description: z.string().nullish(),
  }),
});

/* ---------- Transport ---------- */

/** The configuration for a call: the given one, or the process's; PaymentsNotConfiguredError without keys. */
function resolveConfig(config?: RazorpayConfig | null): RazorpayConfig {
  const resolved = config ?? razorpayConfig();
  if (!resolved) throw new PaymentsNotConfiguredError();
  return resolved;
}

function basicAuth(config: RazorpayConfig): string {
  return `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64")}`;
}

function failureKindFor(status: number): RazorpayFailureKind {
  if (status === 401) return "authentication";
  if (status === 404) return "not_found";
  if (status >= 400 && status < 500) return "rejected";
  return "provider";
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

interface RequestOptions {
  method: "GET" | "POST";
  /** Path with ids, e.g. /v1/payments/pay_123. */
  path: string;
  /** Path for logs, e.g. /v1/payments/:id. */
  route: string;
  body?: unknown;
  config?: RazorpayConfig | null;
}

async function request<S extends z.ZodType>(options: RequestOptions, schema: S): Promise<z.infer<S>> {
  const config = resolveConfig(options.config);
  const started = Date.now();
  let response: Response;
  try {
    response = await fetch(`${config.apiBaseUrl}${options.path}`, {
      method: options.method,
      headers: {
        Authorization: basicAuth(config),
        Accept: "application/json",
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(RAZORPAY_REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    const kind: RazorpayFailureKind = isTimeout(error) ? "timeout" : "network";
    logger.warn("razorpay.request_failed", { method: options.method, route: options.route, kind, ms: Date.now() - started });
    throw new RazorpayApiError(kind, { cause: error });
  }

  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    const kind: RazorpayFailureKind = isTimeout(error) ? "timeout" : "network";
    logger.warn("razorpay.response_unreadable", { method: options.method, route: options.route, kind });
    throw new RazorpayApiError(kind, { httpStatus: response.status, cause: error });
  }
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!response.ok) {
    const parsedError = errorBodySchema.safeParse(json);
    const providerCode = parsedError.success ? (parsedError.data.error.code ?? null) : null;
    const providerDescription = parsedError.success ? (parsedError.data.error.description ?? null) : null;
    const kind = failureKindFor(response.status);
    logger.warn("razorpay.request_rejected", {
      method: options.method,
      route: options.route,
      status: response.status,
      providerCode,
      kind,
    });
    throw new RazorpayApiError(kind, { httpStatus: response.status, providerCode, providerDescription });
  }

  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    logger.error("razorpay.invalid_response", {
      method: options.method,
      route: options.route,
      status: response.status,
      fields: parsed.error.issues.map((issue) => issue.path.join(".") || "(root)").slice(0, 10),
    });
    throw new RazorpayApiError("invalid_response", { httpStatus: response.status });
  }
  return parsed.data;
}

/** Razorpay ids in paths: letters, digits and underscores only. */
function idSegment(id: string): string {
  if (!/^[A-Za-z0-9_]{1,64}$/.test(id)) throw new RazorpayApiError("rejected", { providerDescription: "Malformed Razorpay id." });
  return id;
}

/* ---------- API ---------- */

export interface CreateOrderInput {
  /** Paise. */
  amount: number;
  currency: string;
  /** At most 40 characters (Razorpay's limit); FORGE uses the transaction id. */
  receipt: string;
  /** At most 15 keys. */
  notes: Record<string, string>;
}

/** POST /v1/orders. */
async function createOrder(input: CreateOrderInput, config?: RazorpayConfig | null): Promise<RazorpayOrder> {
  return request(
    { method: "POST", path: "/v1/orders", route: "/v1/orders", body: { ...input, payment_capture: true }, config },
    orderSchema,
  );
}

/** GET /v1/orders/{id}. */
async function fetchOrder(orderId: string, config?: RazorpayConfig | null): Promise<RazorpayOrder> {
  return request({ method: "GET", path: `/v1/orders/${idSegment(orderId)}`, route: "/v1/orders/:id", config }, orderSchema);
}

/** GET /v1/orders/{id}/payments: every payment attempt of an order. */
async function fetchOrderPayments(orderId: string, config?: RazorpayConfig | null): Promise<RazorpayPayment[]> {
  const collection = await request(
    { method: "GET", path: `/v1/orders/${idSegment(orderId)}/payments`, route: "/v1/orders/:id/payments", config },
    paymentCollectionSchema,
  );
  return collection.items;
}

/** GET /v1/payments/{id}. */
async function fetchPayment(paymentId: string, config?: RazorpayConfig | null): Promise<RazorpayPayment> {
  return request({ method: "GET", path: `/v1/payments/${idSegment(paymentId)}`, route: "/v1/payments/:id", config }, paymentSchema);
}

/** POST /v1/payments/{id}/capture (for payments that are only authorized). */
async function capturePayment(
  paymentId: string,
  input: { amount: number; currency: string },
  config?: RazorpayConfig | null,
): Promise<RazorpayPayment> {
  return request(
    {
      method: "POST",
      path: `/v1/payments/${idSegment(paymentId)}/capture`,
      route: "/v1/payments/:id/capture",
      body: { amount: input.amount, currency: input.currency },
      config,
    },
    paymentSchema,
  );
}

/** POST /v1/payments/{id}/refund. Without `amount` the whole payment is refunded. */
async function createRefund(
  paymentId: string,
  input: { amount?: number; notes?: Record<string, string>; receipt?: string } = {},
  config?: RazorpayConfig | null,
): Promise<RazorpayRefund> {
  return request(
    {
      method: "POST",
      path: `/v1/payments/${idSegment(paymentId)}/refund`,
      route: "/v1/payments/:id/refund",
      body: {
        ...(input.amount === undefined ? {} : { amount: input.amount }),
        ...(input.notes ? { notes: input.notes } : {}),
        ...(input.receipt ? { receipt: input.receipt } : {}),
      },
      config,
    },
    refundSchema,
  );
}

/** GET /v1/orders?count=1: a read-only call that proves the keys are accepted (used by `pnpm razorpay:check`). */
async function probeCredentials(config?: RazorpayConfig | null): Promise<void> {
  await request({ method: "GET", path: "/v1/orders?count=1", route: "/v1/orders?count=1", config }, orderCollectionSchema);
}

/** The Razorpay REST calls. Services use this object so tests can replace single calls. */
export const razorpayApi = {
  createOrder,
  fetchOrder,
  fetchOrderPayments,
  fetchPayment,
  capturePayment,
  createRefund,
  probeCredentials,
};

/* ---------- Signatures ---------- */

const HEX_SHA256 = /^[0-9a-f]{64}$/i;

/** Hex HMAC-SHA256 of `payload` with `secret`. */
export function hmacSha256Hex(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

/** Constant-time comparison of an expected hex digest with a received one (malformed input is false). */
function digestMatches(expectedHex: string, received: unknown): boolean {
  if (typeof received !== "string") return false;
  const candidate = received.trim();
  if (!HEX_SHA256.test(candidate)) return false;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = Buffer.from(candidate.toLowerCase(), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Standard Checkout signature: hex HMAC-SHA256(key_secret, order_id + "|" + payment_id),
 * compared in constant time.
 */
export function verifyPaymentSignature(
  input: { orderId: string; paymentId: string; signature: string },
  keySecret: string,
): boolean {
  if (!input.orderId || !input.paymentId || !keySecret) return false;
  return digestMatches(hmacSha256Hex(keySecret, `${input.orderId}|${input.paymentId}`), input.signature);
}

/** Webhook signature: hex HMAC-SHA256(webhook_secret, raw body), compared in constant time. */
export function verifyWebhookSignature(rawBody: string, signature: string | null | undefined, webhookSecret: string): boolean {
  if (!webhookSecret || !signature) return false;
  return digestMatches(hmacSha256Hex(webhookSecret, rawBody), signature);
}
