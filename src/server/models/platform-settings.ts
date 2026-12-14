import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { CURRENCIES, PAYMENT_MODES } from "@/lib/domain/enums";
import { GSTIN_PATTERN, LIMITS } from "@/lib/domain/limits";
import { PLATFORM_SETTINGS_DEFAULTS, type PlatformSettingsValues } from "@/lib/domain/platform-settings";
import { registerModel, type TimestampAttrs } from "./_shared";
import { moneyField, optionalRef, wholeNumber } from "./_fields";

/**
 * platformSettings: a single document with `key: "global"` (not demo data).
 * Read through `getPlatformSettings()` and changed only through
 * `updatePlatformSettings()` (services/settings), which uses `version` for
 * optimistic concurrency. Defaults are PLATFORM_SETTINGS_DEFAULTS
 * (docs/ARCHITECTURE.md §8). Changes to this file go through the data-layer
 * owner (requests).
 */

export const PLATFORM_SETTINGS_KEY = "global";

export interface PlatformSettingsAttrs extends PlatformSettingsValues, TimestampAttrs {
  key: typeof PLATFORM_SETTINGS_KEY;
  updatedBy?: Types.ObjectId | null;
  version: number;
}

export type PlatformSettingsDocument = HydratedDocument<PlatformSettingsAttrs>;

const D = PLATFORM_SETTINGS_DEFAULTS;
const limitField = (defaultValue: number) => ({
  type: Number,
  default: defaultValue,
  min: 1,
  max: 10_000,
  validate: wholeNumber,
});

const platformSettingsSchema = new Schema<PlatformSettingsAttrs>(
  {
    key: { type: String, required: true, enum: [PLATFORM_SETTINGS_KEY], default: PLATFORM_SETTINGS_KEY },
    pricing: {
      currency: { type: String, enum: CURRENCIES, default: D.pricing.currency },
      monthly: moneyField({ default: D.pricing.monthly }),
      introMonthly: moneyField({ default: D.pricing.introMonthly }),
      introPeriods: { type: Number, default: D.pricing.introPeriods, min: 0, max: 24, validate: wholeNumber },
      annual: moneyField({ default: D.pricing.annual }),
    },
    // Member limits (§18). Documents written before the membership revision may
    // still hold plans.free/plans.premium; they are ignored and `pnpm db:init`
    // removes them.
    plans: {
      member: {
        freelancerProposalsPerMonth: limitField(D.plans.member.freelancerProposalsPerMonth),
        clientOpenJobs: limitField(D.plans.member.clientOpenJobs),
      },
    },
    features: {
      demoMode: { type: Boolean, default: D.features.demoMode },
      showcaseLogins: { type: Boolean, default: D.features.showcaseLogins },
      milestonePaymentsMode: { type: String, enum: PAYMENT_MODES, default: D.features.milestonePaymentsMode },
      withdrawalsEnabled: { type: Boolean, default: D.features.withdrawalsEnabled },
      registrationsOpen: { type: Boolean, default: D.features.registrationsOpen },
    },
    billing: {
      sellerName: { type: String, default: D.billing.sellerName, trim: true, maxlength: LIMITS.settings.sellerNameMax },
      sellerAddress: { type: String, default: null, trim: true, maxlength: LIMITS.settings.sellerAddressMax },
      gstin: { type: String, default: null, trim: true, uppercase: true, match: GSTIN_PATTERN },
      taxRatePercent: { type: Number, default: D.billing.taxRatePercent, min: 0, max: 100 },
      pricesIncludeTax: { type: Boolean, default: D.billing.pricesIncludeTax },
    },
    support: {
      email: { type: String, default: null, trim: true, lowercase: true, maxlength: LIMITS.email.max },
      phone: { type: String, default: null, trim: true, maxlength: 20 },
    },
    legal: {
      reviewed: { type: Boolean, default: D.legal.reviewed },
    },
    updatedBy: optionalRef("User"),
    version: { type: Number, default: 1, min: 1, validate: wholeNumber },
  },
  { collection: "platformSettings", timestamps: true },
);

platformSettingsSchema.index({ key: 1 }, { unique: true });

export const PlatformSettingsModel = registerModel<PlatformSettingsAttrs>("PlatformSettings", platformSettingsSchema);
