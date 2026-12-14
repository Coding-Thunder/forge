import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  CURRENCIES,
  PAYMENT_ENVIRONMENTS,
  PAYMENT_PROVIDERS,
  TRANSACTION_KINDS,
  TRANSACTION_STATUSES,
  type Currency,
  type PaymentEnvironment,
  type PaymentProvider,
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
}

export type TransactionDocument = HydratedDocument<TransactionAttrs>;

const L = LIMITS.transaction;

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

export const TransactionModel = registerModel<TransactionAttrs>("Transaction", transactionSchema);
