import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  CURRENCIES,
  INVOICE_ENVIRONMENTS,
  INVOICE_STATUSES,
  type Currency,
  type InvoiceEnvironment,
  type InvoiceStatus,
} from "@/lib/domain/enums";
import { GSTIN_PATTERN, LIMITS } from "@/lib/domain/limits";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";
import { itemCount, moneyField, optionalRef, requiredRef, wholeNumber } from "./_fields";

/**
 * invoices (demo-capable): issued only for captured payments. Owner: F7.
 *
 * `number` is FORGE-YYYY-000001, allocated with `nextSequence("invoice-YYYY")`
 * (services/counters.ts). One invoice per transaction. Amounts are paise:
 * each line's `amount` = quantity × unitAmount and `total` = subtotal + tax.
 * `seller` is a snapshot of the platform billing settings at issue time.
 *
 * Referential policy: never deleted; mistakes are corrected by voiding
 * (status VOID).
 */

export const INVOICE_NUMBER_PATTERN = /^FORGE-\d{4}-\d{6,}$/;

export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unitAmount: number;
  amount: number;
}

export interface InvoiceBillingDetails {
  name: string;
  email: string;
  companyName?: string | null;
  gstin?: string | null;
  address?: string | null;
}

export interface InvoiceSeller {
  name: string;
  address?: string | null;
  gstin?: string | null;
}

export interface InvoiceAttrs extends DemoAttrs, TimestampAttrs {
  number: string;
  user: Types.ObjectId;
  transaction: Types.ObjectId;
  subscription?: Types.ObjectId | null;
  contract?: Types.ObjectId | null;
  milestone?: Types.ObjectId | null;
  lineItems: InvoiceLineItem[];
  subtotal: number;
  tax: number;
  total: number;
  currency: Currency;
  taxLabel?: string | null;
  billingDetails: InvoiceBillingDetails;
  seller: InvoiceSeller;
  environment: InvoiceEnvironment;
  issuedAt: Date;
  status: InvoiceStatus;
}

export type InvoiceDocument = HydratedDocument<InvoiceAttrs>;

const L = LIMITS.invoice;
const gstinField = () => ({ type: String, default: null, trim: true, uppercase: true, match: GSTIN_PATTERN });

const lineItemSchema = new Schema<InvoiceLineItem>(
  {
    description: { type: String, required: true, trim: true, maxlength: L.lineItemDescriptionMax },
    quantity: { type: Number, required: true, min: 1, validate: wholeNumber },
    unitAmount: moneyField(),
    amount: moneyField(),
  },
  { _id: false },
);

lineItemSchema.pre("validate", function checkLineAmount() {
  if (this.amount !== this.quantity * this.unitAmount) {
    this.invalidate("amount", "Line amount must equal quantity × unit amount.", this.amount);
  }
});

const invoiceSchema = new Schema<InvoiceAttrs>(
  {
    number: { type: String, required: true, trim: true, match: INVOICE_NUMBER_PATTERN },
    user: requiredRef("User"),
    transaction: requiredRef("Transaction"),
    subscription: optionalRef("Subscription"),
    contract: optionalRef("Contract"),
    milestone: optionalRef("Milestone"),
    lineItems: { type: [lineItemSchema], validate: itemCount(1, L.lineItemsMax) },
    subtotal: moneyField(),
    tax: moneyField({ default: 0 }),
    total: moneyField(),
    currency: { type: String, enum: CURRENCIES, default: "INR" },
    taxLabel: { type: String, default: null, trim: true, maxlength: L.taxLabelMax },
    billingDetails: {
      name: { type: String, required: true, trim: true, maxlength: LIMITS.personName.max },
      email: { type: String, required: true, trim: true, lowercase: true, maxlength: LIMITS.email.max },
      companyName: { type: String, default: null, trim: true, maxlength: LIMITS.clientProfile.companyNameMax },
      gstin: gstinField(),
      address: { type: String, default: null, trim: true, maxlength: L.addressMax },
    },
    seller: {
      name: { type: String, required: true, trim: true, maxlength: LIMITS.settings.sellerNameMax },
      address: { type: String, default: null, trim: true, maxlength: L.addressMax },
      gstin: gstinField(),
    },
    environment: { type: String, enum: INVOICE_ENVIRONMENTS, required: true },
    issuedAt: { type: Date, required: true, default: Date.now },
    status: { type: String, enum: INVOICE_STATUSES, default: "PAID" },
    ...demoFields,
  },
  { collection: "invoices", timestamps: true },
);

invoiceSchema.pre("validate", function checkTotals() {
  if (this.total !== this.subtotal + this.tax) {
    this.invalidate("total", "Total must equal subtotal + tax.", this.total);
  }
});

invoiceSchema.index({ number: 1 }, { unique: true });
invoiceSchema.index({ transaction: 1 }, { unique: true });
invoiceSchema.index({ user: 1, issuedAt: -1 });

export const InvoiceModel = registerModel<InvoiceAttrs>("Invoice", invoiceSchema);
