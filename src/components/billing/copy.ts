import type { Route } from "next";
import { formatMoney } from "@/lib/money";
import { pluralize } from "@/lib/format";

/**
 * Shared membership copy (docs/ARCHITECTURE.md §18): plain statements built
 * from the platform settings, never hardcoded prices. Isomorphic.
 */

export interface PricingCopyInput {
  monthly: number;
  introMonthly: number;
  introPeriods: number;
  annual: number;
}

/** "₹79 for each of your first 2 monthly payments, then ₹99 a month" (null when there is no intro offer left). */
export function introOfferText(pricing: PricingCopyInput, introPeriodsLeft: number): string | null {
  if (introPeriodsLeft <= 0 || pricing.introMonthly >= pricing.monthly) return null;
  const intro = formatMoney(pricing.introMonthly);
  const regular = formatMoney(pricing.monthly);
  if (introPeriodsLeft === pricing.introPeriods) {
    return pricing.introPeriods === 1
      ? `${intro} for your first monthly payment, then ${regular} a month`
      : `${intro} for each of your first ${pricing.introPeriods} monthly payments, then ${regular} a month`;
  }
  return introPeriodsLeft === 1
    ? `${intro} for your next monthly payment, then ${regular} a month`
    : `${intro} for each of your next ${introPeriodsLeft} monthly payments, then ${regular} a month`;
}

/** "Save ₹389 compared with 12 monthly payments of ₹99" (null without a saving). */
export function annualSavingsText(savings: number | null, monthly: number): string | null {
  if (!savings || savings <= 0) return null;
  return `Save ${formatMoney(savings)} compared with 12 monthly payments of ${formatMoney(monthly)}`;
}

export function payButtonLabel(amount: number): string {
  return `Pay ${formatMoney(amount)} with Razorpay`;
}

/** `/membership/status?tx=<id>&next=<path>`. */
export function checkoutStatusHref(transactionId: string, next: string | null): Route {
  const params = new URLSearchParams({ tx: transactionId });
  if (next) params.set("next", next);
  return `/membership/status?${params.toString()}` as Route;
}

export function limitsText(limits: { freelancerProposalsPerMonth: number; clientOpenJobs: number }) {
  return {
    proposals: `Send up to ${pluralize(limits.freelancerProposalsPerMonth, "proposal")} a month`,
    openJobs: `Keep up to ${pluralize(limits.clientOpenJobs, "open job")} at a time`,
  };
}

/** The renewal terms every checkout states (§18). */
export const RENEWAL_TERMS = [
  "Prepaid: each payment adds 1 month or 12 months to your membership.",
  "No automatic charges. We email you a reminder 3 days before your membership ends.",
  "Cancel any time from your billing page. You keep access until the end of the period you paid for.",
  "Every payment comes with an emailed receipt and an invoice in your account.",
] as const;

export const PROCESSOR_NOTE =
  "Payments are processed by Razorpay (cards, UPI, net banking and wallets). FORGE never sees or stores your card details.";

export const TEST_MODE_NOTE = "Razorpay test mode: no real money is charged, and test memberships never count on the live site.";

/** What every membership surface says while new checkouts cannot start (docs/ARCHITECTURE.md §21). */
export const CHECKOUT_CLOSED_NOTE =
  "Membership checkout is not open yet. You can finish your profile now and come back here once payments open.";

/** Said before checkout while demo mode is on (docs/ARCHITECTURE.md §17). */
export const DEMO_MARKETPLACE_NOTE =
  "FORGE currently shows simulated sample jobs and profiles alongside real ones. Members can browse them, but cannot apply to, hire or pay them, so a membership is only for working with real accounts.";
