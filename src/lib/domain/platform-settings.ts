import { z } from "zod";
import { PAYMENT_MODES, type Currency, type PaymentMode } from "@/lib/domain/enums";
import { GSTIN_PATTERN, LIMITS } from "@/lib/domain/limits";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

/**
 * Platform settings shape, defaults and the patch schema (isomorphic, so the
 * admin settings form validates with the same schema the server applies).
 *
 * Stored as one MongoDB document (`platformSettings`, key "global"). Prices are
 * integer paise. Only SUPER_ADMIN may change settings.
 */

export interface PlatformPricing {
  currency: Currency;
  /** Monthly membership price, paise. */
  monthly: number;
  /** Introductory monthly price for the first `introPeriods` monthly payments, paise. */
  introMonthly: number;
  introPeriods: number;
  /** Annual membership price, paise. */
  annual: number;
}

/** Member limits (docs/ARCHITECTURE.md §18): proposals per Asia/Kolkata calendar month and open jobs at once. */
export interface PlanLimits {
  freelancerProposalsPerMonth: number;
  clientOpenJobs: number;
}

export interface PlatformFeatures {
  /** Show labelled demo data in listings (DemoEnvironmentBanner shows while on). */
  demoMode: boolean;
  /** Allow the labelled demo showcase accounts to sign in. */
  showcaseLogins: boolean;
  milestonePaymentsMode: PaymentMode;
  withdrawalsEnabled: boolean;
  registrationsOpen: boolean;
}

export interface PlatformBilling {
  sellerName: string;
  sellerAddress: string | null;
  gstin: string | null;
  taxRatePercent: number;
  pricesIncludeTax: boolean;
}

export interface PlatformSupport {
  /**
   * Public support email (when set, shown on the contact, about and policy pages, in the public footer and in the home
   * page's structured data; contact-form copies go here when SUPPORT_EMAIL is not set; docs/ARCHITECTURE.md §8).
   */
  email: string | null;
  /** Public support phone number (when set, shown on the contact, about and policy pages, in the public footer and in the home page's structured data; docs/ARCHITECTURE.md §8). */
  phone: string | null;
}

export interface PlatformLegal {
  /**
   * A SUPER_ADMIN confirmed that an adviser reviewed the policy and legal
   * pages. While false those pages show the "Draft — pending legal review"
   * notice (docs/ARCHITECTURE.md §28).
   */
  reviewed: boolean;
}

export interface PlatformSettingsValues {
  pricing: PlatformPricing;
  /** One membership, one set of limits (§18; replaces the earlier free/premium plans). */
  plans: { member: PlanLimits };
  features: PlatformFeatures;
  billing: PlatformBilling;
  support: PlatformSupport;
  legal: PlatformLegal;
}

/** Defaults from docs/ARCHITECTURE.md §8 (used when the document is created). */
export const PLATFORM_SETTINGS_DEFAULTS: PlatformSettingsValues = {
  pricing: { currency: "INR", monthly: 9900, introMonthly: 7900, introPeriods: 2, annual: 79900 },
  plans: {
    member: { freelancerProposalsPerMonth: 60, clientOpenJobs: 20 },
  },
  features: {
    demoMode: true,
    showcaseLogins: false,
    milestonePaymentsMode: "OFF_PLATFORM",
    withdrawalsEnabled: false,
    registrationsOpen: true,
  },
  billing: { sellerName: "FORGE", sellerAddress: null, gstin: null, taxRatePercent: 0, pricesIncludeTax: true },
  support: { email: null, phone: null },
  legal: { reviewed: false },
};

/**
 * The registered legal business name for the public pages, or null while
 * `billing.sellerName` is empty or still the default "FORGE": that is the
 * brand, not a legal name, so the company and policy pages show no legal name
 * until a SUPER_ADMIN enters one (docs/ARCHITECTURE.md §28).
 */
export function legalBusinessName(billing: Pick<PlatformBilling, "sellerName">): string | null {
  const name = billing.sellerName.trim();
  return name && name.toUpperCase() !== PLATFORM_SETTINGS_DEFAULTS.billing.sellerName.toUpperCase() ? name : null;
}

/** Razorpay's smallest order is ₹1. */
const MIN_PRICE_MINOR = 100;

const priceMinor = z
  .number()
  .int("Prices are whole numbers of paise.")
  .min(MIN_PRICE_MINOR, "Prices must be at least ₹1.")
  .max(MAX_AMOUNT_MINOR, "This price is too large.");

/** 5.1 and 0.07 pass even though 5.1 * 100 is 509.99999999999994 in floating point. */
function hasAtMostTwoDecimals(value: number): boolean {
  const scaled = value * 100;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

/** Member limits are at least 1: a membership that allows nothing would be a charge for nothing. */
const planLimit = z.number().int("Use a whole number.").min(1, "Use at least 1.").max(10_000, "Use at most 10,000.");

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .nullable()
    .transform((value) => (value ? value : null));

const planLimitsPatch = z
  .object({ freelancerProposalsPerMonth: planLimit, clientOpenJobs: planLimit })
  .partial()
  .strict();

/**
 * A partial update. Every section and field is optional; unknown keys are
 * rejected. The currency is fixed (INR) and cannot be patched.
 */
export const platformSettingsPatchSchema = z
  .object({
    pricing: z
      .object({
        monthly: priceMinor,
        introMonthly: priceMinor,
        introPeriods: z.number().int("Use a whole number.").min(0, "Cannot be negative.").max(24, "Use at most 24."),
        annual: priceMinor,
      })
      .partial()
      .strict(),
    plans: z.object({ member: planLimitsPatch }).partial().strict(),
    features: z
      .object({
        demoMode: z.boolean(),
        showcaseLogins: z.boolean(),
        milestonePaymentsMode: z.enum(PAYMENT_MODES),
        withdrawalsEnabled: z.boolean(),
        registrationsOpen: z.boolean(),
      })
      .partial()
      .strict(),
    billing: z
      .object({
        sellerName: z
          .string()
          .trim()
          .min(1, "Enter the seller name.")
          .max(LIMITS.settings.sellerNameMax, `Use at most ${LIMITS.settings.sellerNameMax} characters.`),
        sellerAddress: nullableText(LIMITS.settings.sellerAddressMax),
        gstin: z
          .string()
          .trim()
          .toUpperCase()
          .nullable()
          .transform((value) => (value ? value : null))
          .refine((value) => value === null || GSTIN_PATTERN.test(value), "Enter a valid 15-character GSTIN."),
        taxRatePercent: z
          .number()
          .min(0, "Cannot be negative.")
          .max(100, "Use at most 100.")
          .refine(hasAtMostTwoDecimals, "Use at most two decimal places."),
        pricesIncludeTax: z.boolean(),
      })
      .partial()
      .strict(),
    support: z
      .object({
        email: z
          .string()
          .trim()
          .toLowerCase()
          .max(LIMITS.email.max)
          .nullable()
          .transform((value) => (value ? value : null))
          .refine((value) => value === null || z.email().safeParse(value).success, "Enter a valid email address."),
        phone: z
          .string()
          .trim()
          .max(20, "Use at most 20 characters.")
          .nullable()
          .transform((value) => (value ? value : null))
          .refine((value) => value === null || /^\+?[0-9][0-9 ()-]{6,18}$/.test(value), "Enter a valid phone number, for example +91 98765 43210."),
      })
      .partial()
      .strict(),
    legal: z.object({ reviewed: z.boolean() }).partial().strict(),
  })
  .partial()
  .strict();

export type PlatformSettingsPatchInput = z.input<typeof platformSettingsPatchSchema>;
export type PlatformSettingsPatch = z.output<typeof platformSettingsPatchSchema>;

/** Apply a validated patch to a full settings value (pure; returns a new object). */
export function applySettingsPatch(current: PlatformSettingsValues, patch: PlatformSettingsPatch): PlatformSettingsValues {
  return {
    pricing: { ...current.pricing, ...patch.pricing },
    plans: {
      member: { ...current.plans.member, ...patch.plans?.member },
    },
    features: { ...current.features, ...patch.features },
    billing: { ...current.billing, ...patch.billing },
    support: { ...current.support, ...patch.support },
    legal: { ...current.legal, ...patch.legal },
  };
}

/**
 * Rules that involve more than one field, checked on the merged result.
 * Returns field errors keyed by dotted path (empty when valid).
 */
export function validateSettingsConsistency(values: PlatformSettingsValues): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  if (values.pricing.introMonthly > values.pricing.monthly) {
    errors["pricing.introMonthly"] = ["The introductory price cannot be higher than the monthly price."];
  }
  return errors;
}
