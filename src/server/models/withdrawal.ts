import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  WITHDRAWAL_METHODS,
  WITHDRAWAL_STATUSES,
  type WithdrawalMethod,
  type WithdrawalStatus,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";
import { moneyField, optionalRef, requiredRef } from "./_fields";

/**
 * withdrawals (demo-capable): a freelancer's payout request, settled manually
 * by an admin (feature flag `withdrawalsEnabled`, off by default). Owner: F7.
 *
 * `payoutDetailsMasked` is safe to display ("upi: ra***@okaxis").
 * `payoutDetailsEncrypted` (AES-256-GCM, key derived from BETTER_AUTH_SECRET)
 * is excluded from queries by default (`select: false`); only SUPER_ADMIN
 * payout processing selects and decrypts it.
 *
 * Referential policy: never deleted (financial record).
 */

export interface WithdrawalAttrs extends DemoAttrs, TimestampAttrs {
  freelancer: Types.ObjectId;
  amount: number;
  status: WithdrawalStatus;
  method: WithdrawalMethod;
  payoutDetailsMasked: string;
  payoutDetailsEncrypted?: string | null;
  processedBy?: Types.ObjectId | null;
  processedAt?: Date | null;
  reference?: string | null;
  rejectionReason?: string | null;
}

export type WithdrawalDocument = HydratedDocument<WithdrawalAttrs>;

const L = LIMITS.withdrawal;

const withdrawalSchema = new Schema<WithdrawalAttrs>(
  {
    freelancer: requiredRef("User"),
    amount: { ...moneyField(), min: 1 },
    status: { type: String, enum: WITHDRAWAL_STATUSES, default: "REQUESTED" },
    method: { type: String, enum: WITHDRAWAL_METHODS, required: true },
    payoutDetailsMasked: { type: String, required: true, trim: true, maxlength: L.payoutDetailsMaskedMax },
    payoutDetailsEncrypted: { type: String, default: null, select: false, maxlength: L.payoutDetailsEncryptedMax },
    processedBy: optionalRef("User"),
    processedAt: { type: Date, default: null },
    reference: { type: String, default: null, trim: true, maxlength: L.referenceMax },
    rejectionReason: { type: String, default: null, trim: true, maxlength: L.rejectionReasonMax },
    ...demoFields,
  },
  { collection: "withdrawals", timestamps: true },
);

withdrawalSchema.index({ freelancer: 1, createdAt: -1 });
withdrawalSchema.index({ status: 1, createdAt: -1 });

export const WithdrawalModel = registerModel<WithdrawalAttrs>("Withdrawal", withdrawalSchema);
