import type { PlatformBilling, PlatformPricing } from "@/lib/domain/platform-settings";
import type { SubscriptionPlan } from "@/lib/domain/enums";
import type { PlanOptionDTO } from "./types";

/**
 * Membership pricing (docs/ARCHITECTURE.md §18), pure functions over the
 * platform settings. The client only ever names a plan; every amount comes
 * from here, on the server.
 *
 * - MONTHLY costs `introMonthly` while the account has used fewer than
 *   `introPeriods` introductory payments (and the intro price is lower than
 *   the regular one), otherwise `monthly`.
 * - ANNUAL costs `annual`; it never uses the introductory price.
 * - Annual savings are 12 × monthly − annual (null when there is no saving).
 * - Tax follows `platformSettings.billing`: with `pricesIncludeTax` the price
 *   is the total and the tax is the included share; otherwise tax is added.
 */

export const PLAN_PERIOD_MONTHS: Record<SubscriptionPlan, 1 | 12> = { MONTHLY: 1, ANNUAL: 12 };

export interface PlanQuote {
  plan: SubscriptionPlan;
  /** Plan price for this purchase, paise (before tax when tax is added on top). */
  price: number;
  regularPrice: number;
  introApplies: boolean;
  introPeriodsLeft: number;
}

/** Introductory monthly payments still available after `introPeriodsUsed`. */
export function introPeriodsLeft(pricing: PlatformPricing, introPeriodsUsed: number): number {
  return Math.max(0, pricing.introPeriods - Math.max(0, introPeriodsUsed));
}

export function quotePlan(plan: SubscriptionPlan, pricing: PlatformPricing, introPeriodsUsed: number): PlanQuote {
  if (plan === "ANNUAL") {
    return { plan, price: pricing.annual, regularPrice: pricing.annual, introApplies: false, introPeriodsLeft: 0 };
  }
  const left = introPeriodsLeft(pricing, introPeriodsUsed);
  const introApplies = left > 0 && pricing.introMonthly < pricing.monthly;
  return {
    plan,
    price: introApplies ? pricing.introMonthly : pricing.monthly,
    regularPrice: pricing.monthly,
    introApplies,
    introPeriodsLeft: introApplies ? left : 0,
  };
}

/** 12 × monthly − annual, or null when the annual price saves nothing. */
export function annualSavings(pricing: PlatformPricing): number | null {
  const saving = 12 * pricing.monthly - pricing.annual;
  return saving > 0 ? saving : null;
}

const NO_TAX = { taxRatePercent: 0, pricesIncludeTax: true, gstin: null } as const;

/**
 * A plan as offered to an account. `price` and `regularPrice` are what the
 * account would be charged (tax included when tax is added on top), so the
 * pay button always names the real amount.
 */
export function planOption(
  plan: SubscriptionPlan,
  pricing: PlatformPricing,
  introPeriodsUsed: number,
  billing: Pick<PlatformBilling, "taxRatePercent" | "pricesIncludeTax" | "gstin"> = NO_TAX,
): PlanOptionDTO {
  const quote = quotePlan(plan, pricing, introPeriodsUsed);
  const months = PLAN_PERIOD_MONTHS[plan];
  const price = chargeFor(quote.price, billing).total;
  return {
    plan,
    price,
    regularPrice: chargeFor(quote.regularPrice, billing).total,
    introApplies: quote.introApplies,
    introPeriodsLeft: quote.introPeriodsLeft,
    periodLabel: months === 1 ? "1 month" : "12 months",
    perMonthEquivalent: Math.round(price / months),
    annualSavings: plan === "ANNUAL" ? chargedAnnualSavings(pricing, billing) : null,
  };
}

/** The plan prices as charged (tax added when it is not included), for copy that names amounts. */
export function chargedPricing(
  pricing: PlatformPricing,
  billing: Pick<PlatformBilling, "taxRatePercent" | "pricesIncludeTax" | "gstin"> = NO_TAX,
): Pick<PlatformPricing, "currency" | "monthly" | "introMonthly" | "introPeriods" | "annual"> {
  return {
    currency: pricing.currency,
    monthly: chargeFor(pricing.monthly, billing).total,
    introMonthly: chargeFor(pricing.introMonthly, billing).total,
    introPeriods: pricing.introPeriods,
    annual: chargeFor(pricing.annual, billing).total,
  };
}

/** 12 charged monthly payments − the charged annual price, or null without a saving. */
function chargedAnnualSavings(
  pricing: PlatformPricing,
  billing: Pick<PlatformBilling, "taxRatePercent" | "pricesIncludeTax" | "gstin">,
): number | null {
  const charged = chargedPricing(pricing, billing);
  const saving = 12 * charged.monthly - charged.annual;
  return saving > 0 ? saving : null;
}

export interface TaxBreakdown {
  /** Amount charged, paise. */
  total: number;
  subtotal: number;
  tax: number;
  /** "GST 18%" / "Tax 18%", or null without tax. */
  label: string | null;
}

function taxLabel(billing: Pick<PlatformBilling, "taxRatePercent" | "gstin">): string | null {
  if (!(billing.taxRatePercent > 0)) return null;
  const rate = Number.isInteger(billing.taxRatePercent) ? String(billing.taxRatePercent) : billing.taxRatePercent.toFixed(2);
  return `${billing.gstin ? "GST" : "Tax"} ${rate}%`;
}

/** The charge for a plan price under the billing settings (integer paise throughout). */
export function chargeFor(price: number, billing: Pick<PlatformBilling, "taxRatePercent" | "pricesIncludeTax" | "gstin">): TaxBreakdown {
  const rate = billing.taxRatePercent > 0 ? billing.taxRatePercent : 0;
  const label = taxLabel(billing);
  if (rate === 0) return { total: price, subtotal: price, tax: 0, label: null };
  if (billing.pricesIncludeTax) {
    const subtotal = Math.round((price * 100) / (100 + rate));
    return { total: price, subtotal, tax: price - subtotal, label };
  }
  const tax = Math.round((price * rate) / 100);
  return { total: price + tax, subtotal: price, tax, label };
}
