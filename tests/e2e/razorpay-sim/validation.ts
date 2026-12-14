// What: request parsing and validation for the Razorpay simulator (JSON or form-encoded bodies; orders, capture, refunds, Checkout calls).
// Inputs: raw request bodies and their Content-Type.
// Outputs: typed, validated inputs, or RazorpayApiError (400, Razorpay's error shape with `field`).
import { RazorpayApiError, validationError } from "./errors";
import type { CheckoutOutcome, Notes, RefundSpeed } from "./state";

export type RequestBody = Record<string, unknown>;

export const MIN_ORDER_AMOUNT = 100;
export const MAX_RECEIPT_LENGTH = 40;
export const MAX_NOTES = 15;
export const MAX_NOTE_LENGTH = 256;
export const SUPPORTED_CURRENCY = "INR";
export const CHECKOUT_OUTCOMES: readonly CheckoutOutcome[] = ["success", "fail", "invalid_signature", "pending"];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `a=1&notes[plan]=MONTHLY` → { a: "1", notes: { plan: "MONTHLY" } } (Razorpay accepts form bodies too). */
function parseFormBody(raw: string): RequestBody {
  const out: RequestBody = {};
  for (const [key, value] of new URLSearchParams(raw)) {
    const nested = /^([^[\]]+)\[([^[\]]*)\]$/.exec(key);
    if (nested?.[1] !== undefined && nested[2] !== undefined) {
      const parent = nested[1];
      const existing = out[parent];
      const bag: Record<string, unknown> = isPlainObject(existing) ? existing : {};
      bag[nested[2]] = value;
      out[parent] = bag;
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function parseRequestBody(raw: string, contentType: string | undefined): RequestBody {
  if (raw.trim() === "") return {};
  if ((contentType ?? "").toLowerCase().includes("application/x-www-form-urlencoded")) return parseFormBody(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RazorpayApiError(400, "The request body is not valid JSON");
  }
  if (!isPlainObject(parsed)) throw new RazorpayApiError(400, "The request body must be a JSON object");
  return parsed;
}

/** Integer (number or digit-only string, as Razorpay accepts), or null when absent. */
function optionalInteger(value: unknown, field: string): number | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  throw validationError(field, `The ${field} must be an integer.`);
}

function requiredInteger(value: unknown, field: string): number {
  const parsed = optionalInteger(value, field);
  if (parsed === null) throw validationError(field, `The ${field} field is required.`);
  return parsed;
}

function optionalString(value: unknown, field: string, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" && typeof value !== "number") throw validationError(field, `The ${field} must be a string.`);
  const text = String(value);
  if (text.length > maxLength) throw validationError(field, `The ${field} may not be greater than ${maxLength} characters.`);
  return text;
}

function currencyOf(value: unknown, required: boolean): string | null {
  if (value === undefined || value === null || value === "") {
    if (required) throw validationError("currency", "The currency field is required.");
    return null;
  }
  if (value !== SUPPORTED_CURRENCY) {
    throw validationError("currency", "The selected currency is invalid. The simulator supports INR only.");
  }
  return SUPPORTED_CURRENCY;
}

export function parseNotes(value: unknown, field = "notes"): Notes | null {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value) && value.length === 0) return null;
  if (!isPlainObject(value)) throw validationError(field, `The ${field} field must be a key-value object.`);
  const entries = Object.entries(value);
  if (entries.length > MAX_NOTES) throw validationError(field, `The ${field} field may have at most ${MAX_NOTES} keys.`);
  const notes: Notes = {};
  for (const [key, item] of entries) {
    if (typeof item !== "string" && typeof item !== "number") {
      throw validationError(field, `The ${field} values must be strings or numbers.`);
    }
    if (String(item).length > MAX_NOTE_LENGTH) {
      throw validationError(field, `The ${field} values may not be greater than ${MAX_NOTE_LENGTH} characters.`);
    }
    notes[key] = item;
  }
  return notes;
}

export interface CreateOrderInput {
  amount: number;
  currency: string;
  receipt: string | null;
  notes: Notes | null;
}

/** POST /v1/orders: amount (integer paise >= 100), currency INR, receipt (<= 40), notes (<= 15 keys). */
export function parseCreateOrder(body: RequestBody): CreateOrderInput {
  const amount = requiredInteger(body.amount, "amount");
  if (amount < MIN_ORDER_AMOUNT) throw validationError("amount", "Order amount less than minimum amount allowed");
  const currency = currencyOf(body.currency, true) ?? SUPPORTED_CURRENCY;
  const receipt = optionalString(body.receipt, "receipt", MAX_RECEIPT_LENGTH);
  const notes = parseNotes(body.notes);
  return { amount, currency, receipt, notes };
}

/** POST /v1/payments/:id/capture: amount and currency are both required. */
export function parseCapture(body: RequestBody): { amount: number; currency: string } {
  const amount = requiredInteger(body.amount, "amount");
  const currency = currencyOf(body.currency, true) ?? SUPPORTED_CURRENCY;
  return { amount, currency };
}

export interface RefundInput {
  amount: number | null;
  notes: Notes | null;
  receipt: string | null;
  speed: RefundSpeed;
}

/** POST /v1/payments/:id/refund: amount optional (full refund when absent). */
export function parseRefund(body: RequestBody): RefundInput {
  const amount = optionalInteger(body.amount, "amount");
  if (amount !== null && amount <= 0) throw validationError("amount", "The amount must be at least 100.");
  const speed = body.speed === undefined || body.speed === null ? "normal" : body.speed;
  if (speed !== "normal" && speed !== "optimum") throw validationError("speed", "The selected speed is invalid.");
  return {
    amount,
    notes: parseNotes(body.notes),
    receipt: optionalString(body.receipt, "receipt", MAX_RECEIPT_LENGTH),
    speed,
  };
}

export interface CheckoutRequest {
  keyId: string;
  orderId: string;
  amount: number | null;
  currency: string | null;
  email: string | null;
  contact: string | null;
  description: string | null;
  notes: Notes | null;
}

/** POST /v1/checkout/session and /v1/checkout/pay (called by checkout.js from the merchant page). */
export function parseCheckoutRequest(body: RequestBody): CheckoutRequest {
  const keyId = typeof body.key_id === "string" ? body.key_id.trim() : "";
  if (!keyId) throw new RazorpayApiError(400, "No key passed: options.key is required", { field: "key" });
  const orderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
  if (!orderId) {
    throw validationError("order_id", "The order_id field is required. The simulator only supports payments for orders.");
  }
  return {
    keyId,
    orderId,
    amount: optionalInteger(body.amount, "amount"),
    currency: currencyOf(body.currency, false),
    email: optionalString(body.email, "email", 254),
    contact: optionalString(body.contact, "contact", 32),
    description: optionalString(body.description, "description", 2048),
    notes: parseNotes(body.notes),
  };
}

export function parseCheckoutOutcome(body: RequestBody): CheckoutOutcome {
  const outcome = body.outcome;
  if (typeof outcome === "string" && (CHECKOUT_OUTCOMES as readonly string[]).includes(outcome)) {
    return outcome as CheckoutOutcome;
  }
  throw validationError("outcome", `outcome must be one of: ${CHECKOUT_OUTCOMES.join(", ")}`);
}
