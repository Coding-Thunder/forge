import { introOfferText } from "@/components/billing/copy";
import { formatMoney } from "@/lib/money";
import type { PricingOverviewDTO } from "@/server/services/public/types";

/**
 * Plain sentences about the membership prices, built from the settings-based
 * figures (isomorphic; never a hardcoded price).
 */

/** "₹79 for each of your first 2 monthly payments, then ₹99 a month", or null without an offer. */
export function introText(pricing: PricingOverviewDTO): string | null {
  if (!pricing.intro) return null;
  return introOfferText(
    {
      monthly: pricing.monthly.price,
      introMonthly: pricing.intro.price,
      introPeriods: pricing.intro.periods,
      annual: pricing.annual.price,
    },
    pricing.intro.periods,
  );
}

/** "Save ₹389 (32%) compared with 12 monthly payments of ₹99", or null without a saving. */
export function savingsText(pricing: PricingOverviewDTO): string | null {
  if (!pricing.annualSavings) return null;
  const percent = pricing.annualSavingsPercent ? ` (${pricing.annualSavingsPercent}%)` : "";
  return `Save ${formatMoney(pricing.annualSavings)}${percent} compared with 12 monthly payments of ${formatMoney(pricing.monthly.price)}`;
}

/** "Works out at ₹66.58 a month". */
export function perMonthText(pricing: PricingOverviewDTO): string {
  return `Works out at ${formatMoney(pricing.annualPerMonth)} a month`;
}

/** How tax appears in the listed prices. */
export function taxText(pricing: PricingOverviewDTO): string {
  if (!pricing.tax) return "Prices are in Indian rupees (INR). No tax is added at checkout.";
  return `Prices are in Indian rupees (INR) and include ${pricing.tax.label}. Your invoice shows the tax separately.`;
}

/** The renewal terms in one sentence, for summaries. */
export const PREPAID_SUMMARY =
  "Prepaid, with no automatic charges: we remind you 3 days before your membership ends, and you can cancel any time and keep access until the end of the period you paid for.";
