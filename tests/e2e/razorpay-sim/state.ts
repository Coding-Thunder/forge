// What: in-memory state and entity lifecycle of the Razorpay simulator (orders, payments, refunds, checkout attempts), shaped like Razorpay's public API entities.
// Inputs: validated calls from the simulator's HTTP handlers (server.ts) and control endpoints.
// Outputs: Razorpay-shaped entities (order_/pay_/rfnd_ + 14 alphanumerics, unix-second timestamps) and RazorpayApiError for invalid transitions.
import { randomBytes } from "node:crypto";
import { RazorpayApiError, unknownIdError, validationError } from "./errors";

export type NoteValue = string | number;
export type Notes = Record<string, NoteValue>;
/** Razorpay returns `[]` (not `{}`) when an entity has no notes. */
export type NotesField = Notes | [];

export type OrderStatus = "created" | "attempted" | "paid";
export type PaymentStatus = "created" | "authorized" | "captured" | "refunded" | "failed";
export type RefundSpeed = "normal" | "optimum";

export interface OrderEntity {
  id: string;
  entity: "order";
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string | null;
  offer_id: null;
  status: OrderStatus;
  attempts: number;
  notes: NotesField;
  created_at: number;
}

export interface PaymentEntity {
  id: string;
  entity: "payment";
  amount: number;
  currency: string;
  status: PaymentStatus;
  order_id: string;
  invoice_id: null;
  international: false;
  method: "card";
  amount_refunded: number;
  refund_status: null | "partial" | "full";
  captured: boolean;
  description: string | null;
  card_id: null;
  bank: null;
  wallet: null;
  vpa: null;
  email: string;
  contact: string;
  notes: NotesField;
  fee: number | null;
  tax: number | null;
  error_code: string | null;
  error_description: string | null;
  error_source: string | null;
  error_step: string | null;
  error_reason: string | null;
  acquirer_data: Record<string, string | null>;
  created_at: number;
}

export interface RefundEntity {
  id: string;
  entity: "refund";
  amount: number;
  currency: string;
  payment_id: string;
  notes: NotesField;
  receipt: string | null;
  acquirer_data: { arn: null };
  created_at: number;
  batch_id: null;
  status: "processed";
  speed_processed: "normal" | "instant";
  speed_requested: RefundSpeed;
}

export interface Collection<T> {
  entity: "collection";
  count: number;
  items: T[];
}

export type CheckoutOutcome = "success" | "fail" | "invalid_signature" | "pending";

/** One use of the Checkout modal (recorded even when nothing was created, e.g. a forged success). */
export interface CheckoutAttempt {
  at: string;
  orderId: string | null;
  action: "session" | CheckoutOutcome;
  accepted: boolean;
  paymentId: string | null;
  email: string | null;
  error: string | null;
}

export interface PaymentFailure {
  code: string;
  description: string;
  source: string;
  step: string;
  reason: string;
}

/** Defaults Razorpay shows for test payments without customer details. */
export const DEFAULT_PAYMENT_EMAIL = "void@razorpay.com";
export const DEFAULT_PAYMENT_CONTACT = "+919999999999";

const ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
/** Largest multiple of 62 below 256, so the modulo stays uniform. */
const UNBIASED_LIMIT = 248;

/** `<prefix>_` + `length` random alphanumerics, like Razorpay ids (order_EKwxwAgItmmXdp). */
export function randomId(prefix: string, length = 14): string {
  let suffix = "";
  while (suffix.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte >= UNBIASED_LIMIT) continue;
      suffix += ID_ALPHABET[byte % ID_ALPHABET.length];
      if (suffix.length === length) break;
    }
  }
  return `${prefix}_${suffix}`;
}

export function unixNow(): number {
  return Math.floor(Date.now() / 1000);
}

export function notesField(notes: Notes | undefined | null): NotesField {
  return notes && Object.keys(notes).length > 0 ? { ...notes } : [];
}

/** Notes as a plain object (`[]` becomes `{}`), for filtering and display. */
export function notesObject(notes: NotesField): Notes {
  return Array.isArray(notes) ? {} : notes;
}

function copy<T>(value: T): T {
  return structuredClone(value);
}

/** Razorpay's standard pricing for the simulated fee: 2% plus 18% GST on the fee. */
function feeFor(amount: number): { fee: number; tax: number } {
  const base = Math.round(amount * 0.02);
  const tax = Math.round(base * 0.18);
  return { fee: base + tax, tax };
}

export interface StateFilter {
  orderId?: string;
  paymentId?: string;
  email?: string;
}

export interface StateSnapshot {
  orders: OrderEntity[];
  payments: PaymentEntity[];
  refunds: RefundEntity[];
  checkouts: CheckoutAttempt[];
}

export class SimulatorState {
  readonly orders = new Map<string, OrderEntity>();
  readonly payments = new Map<string, PaymentEntity>();
  readonly refunds = new Map<string, RefundEntity>();
  readonly checkouts: CheckoutAttempt[] = [];

  reset(): void {
    this.orders.clear();
    this.payments.clear();
    this.refunds.clear();
    this.checkouts.length = 0;
  }

  // Orders -----------------------------------------------------------------

  createOrder(input: { amount: number; currency: string; receipt: string | null; notes: Notes | null }): OrderEntity {
    const order: OrderEntity = {
      id: randomId("order"),
      entity: "order",
      amount: input.amount,
      amount_paid: 0,
      amount_due: input.amount,
      currency: input.currency,
      receipt: input.receipt,
      offer_id: null,
      status: "created",
      attempts: 0,
      notes: notesField(input.notes),
      created_at: unixNow(),
    };
    this.orders.set(order.id, order);
    return copy(order);
  }

  /** Live (mutable) order; throws "The id provided does not exist". */
  order(id: string): OrderEntity {
    const order = this.orders.get(id);
    if (!order) throw unknownIdError();
    return order;
  }

  orderPayments(orderId: string): PaymentEntity[] {
    this.order(orderId);
    return [...this.payments.values()]
      .filter((payment) => payment.order_id === orderId)
      .sort((a, b) => b.created_at - a.created_at)
      .map(copy);
  }

  // Payments ---------------------------------------------------------------

  payment(id: string): PaymentEntity {
    const payment = this.payments.get(id);
    if (!payment) throw unknownIdError();
    return payment;
  }

  /** A new payment attempt for `order` (status "created"); the order becomes "attempted". */
  createPayment(
    order: OrderEntity,
    input: { email: string | null; contact: string | null; description: string | null; notes: Notes | null },
  ): PaymentEntity {
    const payment: PaymentEntity = {
      id: randomId("pay"),
      entity: "payment",
      amount: order.amount,
      currency: order.currency,
      status: "created",
      order_id: order.id,
      invoice_id: null,
      international: false,
      method: "card",
      amount_refunded: 0,
      refund_status: null,
      captured: false,
      description: input.description,
      card_id: null,
      bank: null,
      wallet: null,
      vpa: null,
      email: input.email || DEFAULT_PAYMENT_EMAIL,
      contact: input.contact || DEFAULT_PAYMENT_CONTACT,
      notes: notesField(input.notes),
      fee: null,
      tax: null,
      error_code: null,
      error_description: null,
      error_source: null,
      error_step: null,
      error_reason: null,
      acquirer_data: { auth_code: null },
      created_at: unixNow(),
    };
    this.payments.set(payment.id, payment);
    order.attempts += 1;
    if (order.status === "created") order.status = "attempted";
    return payment;
  }

  authorizePayment(payment: PaymentEntity): void {
    if (payment.status !== "created") {
      throw new RazorpayApiError(400, `Payment ${payment.id} is ${payment.status}; only created payments can be authorized`);
    }
    payment.status = "authorized";
    payment.acquirer_data = { auth_code: String(100000 + Math.floor(Math.random() * 900000)) };
  }

  /** authorized → captured, with Razorpay's capture rules (amount and currency must match). */
  capturePayment(payment: PaymentEntity, input?: { amount: number; currency: string }): void {
    if (payment.status === "captured" || payment.status === "refunded") {
      throw new RazorpayApiError(400, "This payment has already been captured");
    }
    if (payment.status !== "authorized") {
      throw new RazorpayApiError(400, "Only payments which have been authorized and not yet captured can be captured");
    }
    if (input && input.amount !== payment.amount) {
      throw validationError("amount", "Capture amount must be equal to the amount authorized");
    }
    if (input && input.currency !== payment.currency) {
      throw validationError("currency", "Currency should be same as the payment currency");
    }
    const { fee, tax } = feeFor(payment.amount);
    payment.status = "captured";
    payment.captured = true;
    payment.fee = fee;
    payment.tax = tax;
    const order = this.order(payment.order_id);
    order.status = "paid";
    order.amount_paid = order.amount;
    order.amount_due = 0;
  }

  /** created/authorized → failed with Razorpay's error fields. */
  failPayment(payment: PaymentEntity, failure: PaymentFailure): void {
    if (payment.status !== "created" && payment.status !== "authorized") {
      throw new RazorpayApiError(400, `Payment ${payment.id} is ${payment.status}; only created or authorized payments can fail`);
    }
    payment.status = "failed";
    payment.error_code = failure.code;
    payment.error_description = failure.description;
    payment.error_source = failure.source;
    payment.error_step = failure.step;
    payment.error_reason = failure.reason;
  }

  // Refunds ----------------------------------------------------------------

  refund(id: string): RefundEntity {
    const refund = this.refunds.get(id);
    if (!refund) throw unknownIdError();
    return refund;
  }

  paymentRefunds(paymentId: string): RefundEntity[] {
    this.payment(paymentId);
    return [...this.refunds.values()]
      .filter((refund) => refund.payment_id === paymentId)
      .sort((a, b) => b.created_at - a.created_at)
      .map(copy);
  }

  /** Full (no amount) or partial refund of a captured payment; processed immediately. */
  refundPayment(
    payment: PaymentEntity,
    input: { amount: number | null; notes: Notes | null; receipt: string | null; speed: RefundSpeed },
  ): RefundEntity {
    if (payment.status === "refunded") throw new RazorpayApiError(400, "The payment has been fully refunded already");
    if (payment.status !== "captured") {
      throw new RazorpayApiError(400, "Only captured payments can be refunded");
    }
    const refundable = payment.amount - payment.amount_refunded;
    const amount = input.amount ?? refundable;
    if (amount < 100) throw validationError("amount", "The refund amount must be at least INR 1.00 (100 paise)");
    if (amount > refundable) {
      throw validationError("amount", "The refund amount provided is greater than amount captured");
    }
    const refund: RefundEntity = {
      id: randomId("rfnd"),
      entity: "refund",
      amount,
      currency: payment.currency,
      payment_id: payment.id,
      notes: notesField(input.notes),
      receipt: input.receipt,
      acquirer_data: { arn: null },
      created_at: unixNow(),
      batch_id: null,
      status: "processed",
      speed_processed: input.speed === "optimum" ? "instant" : "normal",
      speed_requested: input.speed,
    };
    this.refunds.set(refund.id, refund);
    payment.amount_refunded += amount;
    if (payment.amount_refunded >= payment.amount) {
      payment.refund_status = "full";
      payment.status = "refunded";
    } else {
      payment.refund_status = "partial";
    }
    return refund;
  }

  // Checkout log -----------------------------------------------------------

  recordCheckout(attempt: Omit<CheckoutAttempt, "at">): void {
    this.checkouts.push({ at: new Date().toISOString(), ...attempt });
    if (this.checkouts.length > 5_000) this.checkouts.splice(0, this.checkouts.length - 5_000);
  }

  // Snapshots --------------------------------------------------------------

  snapshot(filter: StateFilter = {}): StateSnapshot {
    const email = filter.email?.trim().toLowerCase();
    let payments = [...this.payments.values()];
    if (filter.orderId) payments = payments.filter((payment) => payment.order_id === filter.orderId);
    if (filter.paymentId) payments = payments.filter((payment) => payment.id === filter.paymentId);
    if (email) payments = payments.filter((payment) => payment.email.toLowerCase() === email);

    const filtered = Boolean(filter.orderId || filter.paymentId || email);
    const orderIds = new Set(payments.map((payment) => payment.order_id));
    if (filter.orderId) orderIds.add(filter.orderId);
    const orders = [...this.orders.values()].filter((order) => !filtered || orderIds.has(order.id));
    const paymentIds = new Set(payments.map((payment) => payment.id));
    const refunds = [...this.refunds.values()].filter((refund) => !filtered || paymentIds.has(refund.payment_id));
    const checkouts = this.checkouts.filter(
      (attempt) =>
        !filtered ||
        (attempt.orderId !== null && orderIds.has(attempt.orderId)) ||
        (email !== undefined && attempt.email?.toLowerCase() === email),
    );
    return {
      orders: orders.map(copy),
      payments: payments.map(copy),
      refunds: refunds.map(copy),
      checkouts: checkouts.map(copy),
    };
  }
}
