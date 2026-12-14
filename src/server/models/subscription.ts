import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  PAYMENT_ENVIRONMENTS,
  SUBSCRIPTION_ENDED_REASONS,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_SOURCES,
  SUBSCRIPTION_STATUSES,
  type PaymentEnvironment,
  type SubscriptionEndedReason,
  type SubscriptionPlan,
  type SubscriptionSource,
  type SubscriptionStatus,
} from "@/lib/domain/enums";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";
import { counterField, moneyField, optionalRef, requiredRef } from "./_fields";

/**
 * subscriptions (demo-capable): the FORGE membership record
 * (docs/ARCHITECTURE.md §8, §18). Owner: F7.
 *
 * - At most ONE non-demo document per user (unique partial index on `user`
 *   where `isDemo` is false). Every purchase, renewal or grant updates it.
 * - Memberships are prepaid periods: each verified payment (or a Super Admin
 *   grant) extends `currentPeriodEnd` from max(now, currentPeriodEnd).
 * - Access (computed by `getMembership()` in src/server/billing/entitlements.ts,
 *   never by callers): `isDemo` false, status ACTIVE, `currentPeriodEnd` in
 *   the future, `source` PAYMENT or COMPLIMENTARY, and an `environment` this
 *   process counts (test and live payments never mix).
 * - `source` PAYMENT is set only after a server-verified captured Razorpay
 *   payment; COMPLIMENTARY only by `grantComplimentaryMembership` (audited,
 *   environment NONE, never revenue).
 * - Cancelling sets `cancelAtPeriodEnd` (no reminders, access until the end);
 *   expiry, refunds and revocations set status EXPIRED with `endedReason`.
 * - `priceApplied` is paise (the latest period).
 *
 * Referential policy: never deleted (billing history); demo subscriptions go
 * with a demo reset.
 */

export interface SubscriptionAttrs extends DemoAttrs, TimestampAttrs {
  user: Types.ObjectId;
  /** Plan of the latest period. */
  plan: SubscriptionPlan;
  source: SubscriptionSource;
  /** Razorpay mode of the payments that funded it; NONE for complimentary memberships. */
  environment: PaymentEnvironment;
  priceApplied: number;
  introApplied: boolean;
  status: SubscriptionStatus;
  endedReason?: SubscriptionEndedReason | null;
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  cancelAtPeriodEnd: boolean;
  cancelledAt?: Date | null;
  periodsPaid: number;
  introPeriodsUsed: number;
  lastTransaction?: Types.ObjectId | null;
  grantedBy?: Types.ObjectId | null;
  grantNote?: string | null;
  revokedAt?: Date | null;
  revokedBy?: Types.ObjectId | null;
  /** The `currentPeriodEnd` the renewal reminder was sent for (one reminder per period). */
  renewalReminderFor?: Date | null;
}

export type SubscriptionDocument = HydratedDocument<SubscriptionAttrs>;

const subscriptionSchema = new Schema<SubscriptionAttrs>(
  {
    user: requiredRef("User"),
    plan: { type: String, enum: SUBSCRIPTION_PLANS, required: true },
    source: { type: String, enum: SUBSCRIPTION_SOURCES, required: true },
    environment: { type: String, enum: PAYMENT_ENVIRONMENTS, required: true },
    priceApplied: moneyField(),
    introApplied: { type: Boolean, default: false },
    status: { type: String, enum: SUBSCRIPTION_STATUSES, default: "PENDING" },
    endedReason: { type: String, enum: SUBSCRIPTION_ENDED_REASONS, default: null },
    currentPeriodStart: { type: Date, default: null },
    currentPeriodEnd: { type: Date, default: null },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    cancelledAt: { type: Date, default: null },
    periodsPaid: counterField(),
    introPeriodsUsed: counterField(),
    lastTransaction: optionalRef("Transaction"),
    grantedBy: optionalRef("User"),
    grantNote: { type: String, default: null, trim: true, maxlength: 500 },
    revokedAt: { type: Date, default: null },
    revokedBy: optionalRef("User"),
    renewalReminderFor: { type: Date, default: null },
    ...demoFields,
  },
  { collection: "subscriptions", timestamps: true },
);

// One real membership record per user; demo records are exempt (a demo reset removes them).
subscriptionSchema.index({ user: 1 }, { unique: true, partialFilterExpression: { isDemo: false } });
subscriptionSchema.index({ user: 1, status: 1 });
subscriptionSchema.index({ status: 1, currentPeriodEnd: 1 });

export const SubscriptionModel = registerModel<SubscriptionAttrs>("Subscription", subscriptionSchema);
