import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  CURRENCIES,
  PAYMENT_ENVIRONMENTS,
  PAYMENT_PROVIDERS,
  PAYMENT_REVIEW_REASONS,
  TRANSACTION_KINDS,
  TRANSACTION_STATUSES,
  type Currency,
  SUBSCRIPTION_PLANS,
  type PaymentEnvironment,
  type PaymentProvider,
  type PaymentReviewReason,
  type SubscriptionPlan,
  type TransactionKind,
  type TransactionStatus,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";
import { moneyField, optionalRef, requiredRef } from "./_fields";

/**
 * transactions (demo-capable): every money movement or record. Owner: F7.
 *
 * `user` is the payer for payments and the payee for payouts. `amount` is
 * paise. Razorpay ids are unique when present (absent until known). Revenue
 * analytics count only `isDemo: false`, `status: CAPTURED`; off-platform
 * records (`RECORDED`) are never revenue.
 *
 * F7 additions (docs/ARCHITECTURE.md §21):
 * - `membership`: what a SUBSCRIPTION_PAYMENT checkout bought (plan and
 *   whether the introductory price applied), fixed on the server when the
 *   order is created, so fulfilment never relies on client input.
 * - `breakdown`: subtotal and tax of the charged amount (paise), computed
 *   from `platformSettings.billing` at order time; invoices copy it.
 * - `refundOf` and `razorpayRefundId`: a REFUND transaction points at the
 *   payment it returned; the Razorpay refund id is unique when present, so a
 *   refund webhook and the admin refund can never record it twice.
 * - `membership.periodStart` / `membership.periodEnd`: the membership period
 *   a captured SUBSCRIPTION_PAYMENT bought, recorded at fulfilment (a refund
 *   removes exactly that period). Absent on checkouts that were never paid.
 * - At most ONE open (CREATED or PENDING) real SUBSCRIPTION_PAYMENT per user,
 *   enforced by a unique partial index. A checkout replaced by a newer one is
 *   FAILED with `supersededBy` pointing at the new one.
 * - `review`: a captured membership payment an admin should look at (paid
 *   after its checkout was replaced or expired, or after the conditions it
 *   was priced on stopped holding). Absent when nothing needs review.
 * - `lastReconciledAt`: when the reconciliation job last asked Razorpay
 *   about this checkout (it checks the least recently checked first).
 *
 * Referential policy: never deleted (financial record); demo transactions go
 * with a reset.
 */

export interface TransactionRefs {
  subscription?: Types.ObjectId | null;
  invoice?: Types.ObjectId | null;
  contract?: Types.ObjectId | null;
  milestone?: Types.ObjectId | null;
  withdrawal?: Types.ObjectId | null;
}

export interface TransactionMembership {
  plan: SubscriptionPlan;
  introApplied: boolean;
  /** The period this payment bought (set when it is captured). */
  periodStart?: Date | null;
  periodEnd?: Date | null;
}

export interface TransactionReview {
  reasons: PaymentReviewReason[];
  flaggedAt: Date;
  resolvedAt?: Date | null;
  resolvedBy?: Types.ObjectId | null;
}

export interface TransactionBreakdown {
  subtotal: number;
  tax: number;
  taxLabel?: string | null;
}

export interface TransactionAttrs extends DemoAttrs, TimestampAttrs {
  user: Types.ObjectId;
  counterparty?: Types.ObjectId | null;
  kind: TransactionKind;
  amount: number;
  currency: Currency;
  status: TransactionStatus;
  provider: PaymentProvider;
  environment: PaymentEnvironment;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  signatureVerifiedAt?: Date | null;
  capturedAt?: Date | null;
  failureReason?: string | null;
  refs: TransactionRefs;
  notes?: string | null;
  membership?: TransactionMembership | null;
  breakdown?: TransactionBreakdown | null;
  refundOf?: Types.ObjectId | null;
  razorpayRefundId?: string | null;
  supersededBy?: Types.ObjectId | null;
  review?: TransactionReview | null;
  lastReconciledAt?: Date | null;
}

export type TransactionDocument = HydratedDocument<TransactionAttrs>;

const L = LIMITS.transaction;

const membershipSchema = new Schema<TransactionMembership>(
  {
    plan: { type: String, enum: SUBSCRIPTION_PLANS, required: true },
    introApplied: { type: Boolean, required: true, default: false },
    // No defaults: absent until the payment is captured.
    periodStart: { type: Date },
    periodEnd: { type: Date },
  },
  { _id: false },
);

const reviewSchema = new Schema<TransactionReview>(
  {
    reasons: { type: [{ type: String, enum: PAYMENT_REVIEW_REASONS }], required: true },
    flaggedAt: { type: Date, required: true },
    resolvedAt: { type: Date, default: null },
    resolvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { _id: false },
);

const breakdownSchema = new Schema<TransactionBreakdown>(
  {
    subtotal: moneyField(),
    tax: moneyField({ default: 0 }),
    taxLabel: { type: String, default: null, trim: true, maxlength: LIMITS.invoice.taxLabelMax },
  },
  { _id: false },
);

const transactionSchema = new Schema<TransactionAttrs>(
  {
    user: requiredRef("User"),
    counterparty: optionalRef("User"),
    kind: { type: String, enum: TRANSACTION_KINDS, required: true },
    amount: moneyField(),
    currency: { type: String, enum: CURRENCIES, default: "INR" },
    status: { type: String, enum: TRANSACTION_STATUSES, required: true, default: "CREATED" },
    provider: { type: String, enum: PAYMENT_PROVIDERS, required: true },
    environment: { type: String, enum: PAYMENT_ENVIRONMENTS, required: true },
    // No default: the field stays absent until known, so the unique indexes
    // below only see real ids.
    razorpayOrderId: { type: String, trim: true, maxlength: L.providerIdMax },
    razorpayPaymentId: { type: String, trim: true, maxlength: L.providerIdMax },
    signatureVerifiedAt: { type: Date, default: null },
    capturedAt: { type: Date, default: null },
    failureReason: { type: String, default: null, trim: true, maxlength: L.failureReasonMax },
    refs: {
      subscription: optionalRef("Subscription"),
      invoice: optionalRef("Invoice"),
      contract: optionalRef("Contract"),
      milestone: optionalRef("Milestone"),
      withdrawal: optionalRef("Withdrawal"),
    },
    notes: { type: String, default: null, trim: true, maxlength: L.notesMax },
    membership: { type: membershipSchema, default: null },
    breakdown: { type: breakdownSchema, default: null },
    refundOf: optionalRef("Transaction"),
    // No default, like the other Razorpay ids (see the unique index below).
    razorpayRefundId: { type: String, trim: true, maxlength: L.providerIdMax },
    // No defaults: absent unless the checkout was replaced, needs review or was reconciled.
    supersededBy: { type: Schema.Types.ObjectId, ref: "Transaction" },
    review: { type: reviewSchema },
    lastReconciledAt: { type: Date },
    ...demoFields,
  },
  { collection: "transactions", timestamps: true },
);

transactionSchema.index({ user: 1, createdAt: -1 });
transactionSchema.index({ kind: 1, status: 1, environment: 1, capturedAt: 1 });
transactionSchema.index(
  { razorpayOrderId: 1 },
  { unique: true, partialFilterExpression: { razorpayOrderId: { $type: "string" } } },
);
transactionSchema.index(
  { razorpayPaymentId: 1 },
  { unique: true, partialFilterExpression: { razorpayPaymentId: { $type: "string" } } },
);
transactionSchema.index(
  { razorpayRefundId: 1 },
  { unique: true, partialFilterExpression: { razorpayRefundId: { $type: "string" } } },
);
// Stale checkout cleanup (CREATED older than 24 hours), reconciliation and milestone payment lookups.
transactionSchema.index({ status: 1, createdAt: 1 });
transactionSchema.index({ "refs.milestone": 1, kind: 1 });
// The refunds of a payment (refund totals, earnings net of refunds, the admin drawer).
transactionSchema.index({ refundOf: 1 });
// A freelancer's earnings, balance and payment history (payments to them carry them as counterparty).
transactionSchema.index({ counterparty: 1, kind: 1, status: 1 });
// At most one open membership checkout per member (docs/ARCHITECTURE.md §21).
transactionSchema.index(
  { user: 1 },
  {
    name: "one_open_membership_checkout",
    unique: true,
    partialFilterExpression: { kind: "SUBSCRIPTION_PAYMENT", status: { $in: ["CREATED", "PENDING"] }, isDemo: false },
  },
);
// Payments waiting for an admin's review (/admin/payments).
transactionSchema.index({ "review.resolvedAt": 1, "review.flaggedAt": -1 }, { partialFilterExpression: { "review.flaggedAt": { $type: "date" } } });

export const TransactionModel = registerModel<TransactionAttrs>("Transaction", transactionSchema);
