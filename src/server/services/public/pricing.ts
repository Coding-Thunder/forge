import "server-only";
import type { Route } from "next";
import { CHECKOUT_CLOSED_NOTE, CHECKOUT_CLOSED_VISITOR_NOTE } from "@/components/billing/copy";
import type { MembershipStatus, Role, SubscriptionPlan } from "@/lib/domain/enums";
import type { PlatformSettingsValues } from "@/lib/domain/platform-settings";
import { razorpayConfig } from "@/lib/env";
import { chargedPricing, chargeFor } from "@/server/services/billing/pricing";
import { billingPathFor } from "@/server/services/billing/shared";
import { getPlatformSettings } from "@/server/services/settings";
import { hasDemoData } from "@/server/services/settings/demo";
import type { PricingCta, PricingOverviewDTO } from "./types";

/**
 * The public pricing page (F1, docs/ARCHITECTURE.md §18): every amount comes
 * from the platform settings through F7's pricing functions, as the account
 * would be charged (tax added when it is not included in the prices).
 */

export type PricingSettings = Pick<PlatformSettingsValues, "pricing" | "plans" | "billing" | "features">;

/**
 * The pricing page's figures for the given settings (pure). `demoData`: the
 * database holds demo data; `demoMode` is true only with demo mode on as well
 * (`showDemoDisclosures`, §17). The note before a purchase takes its "most"
 * or "some" wording from `getSampleDisclosure()`, not from this flag.
 */
export function buildPricingOverview(settings: PricingSettings, options: { testMode: boolean; demoData: boolean }): PricingOverviewDTO {
  const charged = chargedPricing(settings.pricing, settings.billing);
  const twelveMonthly = 12 * charged.monthly;
  const saving = twelveMonthly - charged.annual;
  const annualSavings = saving > 0 ? saving : null;
  const taxLabel = chargeFor(settings.pricing.monthly, settings.billing).label;
  return {
    currency: charged.currency,
    monthly: { plan: "MONTHLY", price: charged.monthly, periodLabel: "1 month" },
    annual: { plan: "ANNUAL", price: charged.annual, periodLabel: "12 months" },
    intro:
      charged.introPeriods > 0 && charged.introMonthly < charged.monthly
        ? { price: charged.introMonthly, periods: charged.introPeriods }
        : null,
    annualSavings,
    annualSavingsPercent: annualSavings ? Math.floor((annualSavings * 100) / twelveMonthly) : null,
    annualPerMonth: Math.round(charged.annual / 12),
    limits: {
      freelancerProposalsPerMonth: settings.plans.member.freelancerProposalsPerMonth,
      clientOpenJobs: settings.plans.member.clientOpenJobs,
    },
    tax: taxLabel ? { label: taxLabel, included: settings.billing.pricesIncludeTax } : null,
    demoMode: settings.features.demoMode && options.demoData,
    testMode: options.testMode,
  };
}

/** The pricing page's figures from the current settings. */
export async function getPricingOverview(): Promise<PricingOverviewDTO> {
  const [settings, demoData] = await Promise.all([getPlatformSettings(), hasDemoData()]);
  return buildPricingOverview(settings, { testMode: razorpayConfig()?.mode === "test", demoData });
}

export interface PricingViewer {
  role: Role | null;
  isDemo: boolean;
  membership: { status: MembershipStatus; hasAccess: boolean };
}

const PLAN_LABELS: Record<SubscriptionPlan, string> = { MONTHLY: "Choose monthly", ANNUAL: "Choose annual" };

function membershipLink(plan: SubscriptionPlan): Route {
  return plan === "MONTHLY" ? "/membership?plan=MONTHLY" : "/membership?plan=ANNUAL";
}

const STATUS_NOTES: Partial<Record<MembershipStatus, string>> = {
  EXPIRED: "Your membership has ended. Choose a plan to renew it.",
  PENDING: "A membership payment is still being processed. Open the membership page to check on it.",
  FAILED: "Your last membership payment did not go through. Choose a plan to try again.",
};

export interface PricingCtaOptions {
  /** `isPaymentsConfigured()`: whether new checkouts can start (§18, §21). */
  checkoutOpen: boolean;
}

/**
 * The calls to action for one viewer: visitors create an account, and read
 * the visitor form of the closed-checkout sentence while checkout is closed;
 * accounts without membership access choose a plan on /membership while
 * checkout is open, and read the closed-checkout sentence while it is not
 * (§18: no plan button and no "Choose a plan" then); members manage their
 * membership; staff and sample accounts get no purchase button.
 */
export function pricingCtaFor(viewer: PricingViewer | null, options: PricingCtaOptions): PricingCta {
  if (!viewer) {
    const register: Route = "/register";
    return {
      audience: "visitor",
      plans: {
        MONTHLY: { href: register, label: "Create an account" },
        ANNUAL: { href: register, label: "Create an account" },
      },
      manage: null,
      note: options.checkoutOpen ? null : CHECKOUT_CLOSED_VISITOR_NOTE,
    };
  }
  if (viewer.role === "ADMIN" || viewer.role === "SUPER_ADMIN") {
    return { audience: "staff", plans: null, manage: null, note: "Staff accounts do not need a membership." };
  }
  if (viewer.isDemo) {
    return {
      audience: "demo",
      plans: null,
      manage: null,
      note: "This is a sample account, so it cannot buy a membership.",
    };
  }
  if (viewer.membership.hasAccess) {
    return {
      audience: "member",
      plans: null,
      manage: { href: billingPathFor(viewer.role), label: "Manage membership" },
      note: "Your membership is active.",
    };
  }
  if (!options.checkoutOpen) {
    return {
      audience: "needs-membership",
      plans: null,
      manage: null,
      note: viewer.membership.status === "PENDING" ? (STATUS_NOTES.PENDING ?? CHECKOUT_CLOSED_NOTE) : CHECKOUT_CLOSED_NOTE,
    };
  }
  return {
    audience: "needs-membership",
    plans: {
      MONTHLY: { href: membershipLink("MONTHLY"), label: PLAN_LABELS.MONTHLY },
      ANNUAL: { href: membershipLink("ANNUAL"), label: PLAN_LABELS.ANNUAL },
    },
    manage: null,
    note: STATUS_NOTES[viewer.membership.status] ?? null,
  };
}
