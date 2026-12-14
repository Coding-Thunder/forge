import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  CONTRACT_STATUSES,
  CONTRACT_TYPES,
  CURRENCIES,
  PAYMENT_MODES,
  type ContractStatus,
  type ContractType,
  type Currency,
  type PaymentMode,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";
import { moneyField, optionalRef, requiredRef } from "./_fields";

/**
 * contracts (demo-capable). Owner: F5.
 *
 * Created from an accepted proposal as an offer (PENDING_ACCEPTANCE); the
 * freelancer accepts or declines. `amount` is the total in paise.
 * `paymentMode` is copied from platform settings at creation and never
 * changes afterwards. Every status change appends to `statusHistory`
 * (`by` is null for system transitions).
 *
 * Referential policy: contracts are never deleted (they anchor milestones,
 * reviews, disputes, payments and invoices); demo contracts go with a reset.
 */

export interface ContractStatusChange {
  status: ContractStatus;
  at: Date;
  by?: Types.ObjectId | null;
  note?: string | null;
}

export interface ContractCancellation {
  by: Types.ObjectId;
  reason: string;
  at: Date;
}

export interface ContractAttrs extends DemoAttrs, TimestampAttrs {
  job: Types.ObjectId;
  proposal: Types.ObjectId;
  client: Types.ObjectId;
  freelancer: Types.ObjectId;
  title: string;
  terms: string;
  type: ContractType;
  amount: number;
  currency: Currency;
  paymentMode: PaymentMode;
  startDate: Date;
  deadline?: Date | null;
  status: ContractStatus;
  statusHistory: ContractStatusChange[];
  acceptedAt?: Date | null;
  completedAt?: Date | null;
  cancellation?: ContractCancellation | null;
  reviewsEnabledAt?: Date | null;
}

export type ContractDocument = HydratedDocument<ContractAttrs>;

const L = LIMITS.contract;

const statusChangeSchema = new Schema<ContractStatusChange>(
  {
    status: { type: String, enum: CONTRACT_STATUSES, required: true },
    at: { type: Date, required: true, default: Date.now },
    by: optionalRef("User"),
    note: { type: String, default: null, trim: true, maxlength: L.statusNoteMax },
  },
  { _id: false },
);

const cancellationSchema = new Schema<ContractCancellation>(
  {
    by: requiredRef("User"),
    reason: { type: String, required: true, trim: true, maxlength: L.cancellationReasonMax },
    at: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const contractSchema = new Schema<ContractAttrs>(
  {
    job: requiredRef("Job"),
    proposal: requiredRef("Proposal"),
    client: requiredRef("User"),
    freelancer: requiredRef("User"),
    title: { type: String, required: true, trim: true, maxlength: L.titleMax },
    terms: { type: String, default: "", trim: true, maxlength: L.termsMax },
    type: { type: String, enum: CONTRACT_TYPES, required: true },
    amount: moneyField(),
    currency: { type: String, enum: CURRENCIES, default: "INR" },
    paymentMode: { type: String, enum: PAYMENT_MODES, required: true, default: "OFF_PLATFORM" },
    startDate: { type: Date, required: true, default: Date.now },
    deadline: { type: Date, default: null },
    status: { type: String, enum: CONTRACT_STATUSES, default: "PENDING_ACCEPTANCE" },
    statusHistory: { type: [statusChangeSchema], default: [] },
    acceptedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancellation: { type: cancellationSchema, default: null },
    reviewsEnabledAt: { type: Date, default: null },
    ...demoFields,
  },
  { collection: "contracts", timestamps: true },
);

contractSchema.index({ client: 1, status: 1, createdAt: -1 });
contractSchema.index({ freelancer: 1, status: 1, createdAt: -1 });
contractSchema.index({ job: 1 });
contractSchema.index({ proposal: 1 });

export const ContractModel = registerModel<ContractAttrs>("Contract", contractSchema);
