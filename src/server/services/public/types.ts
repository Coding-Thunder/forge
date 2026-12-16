import type { Route } from "next";
import type { Currency, SubscriptionPlan } from "@/lib/domain/enums";

/** DTOs of the public site services (F1). Plain and serializable. */

export interface PublicCategoryDTO {
  id: string;
  name: string;
  slug: string;
  description: string;
  /** Lucide icon name; render with `categoryIcon()` from @/lib/domain/category-icons. */
  icon: string;
  /**
   * Open public jobs in the category, or null when no count is shown. On the
   * marketing pages this only ever counts real jobs (never demo data, §17)
   * and is null for zero.
   */
  openJobCount: number | null;
}

export interface PublicSkillRefDTO {
  id: string;
  name: string;
  slug: string;
}

export interface CategoryOverviewDTO extends PublicCategoryDTO {
  skills: PublicSkillRefDTO[];
}

export interface TrendingSkillDTO extends PublicSkillRefDTO {
  /** Open public jobs published in the trending window that ask for the skill. */
  jobCount: number;
}

export interface PlanPriceDTO {
  plan: SubscriptionPlan;
  /** What one payment costs, paise (tax included when tax is added on top). */
  price: number;
  periodLabel: string;
}

export interface PricingOverviewDTO {
  currency: Currency;
  monthly: PlanPriceDTO;
  annual: PlanPriceDTO;
  /** Introductory monthly price and how many monthly payments it covers; null without an offer. */
  intro: { price: number; periods: number } | null;
  /** 12 × monthly − annual, paise; null when the annual plan saves nothing. */
  annualSavings: number | null;
  /** The saving as a whole percentage of 12 monthly payments (rounded down); null without a saving. */
  annualSavingsPercent: number | null;
  /** The annual price spread over 12 months, paise (rounded). */
  annualPerMonth: number;
  limits: { freelancerProposalsPerMonth: number; clientOpenJobs: number };
  /** How tax is shown: null when no tax applies, else e.g. "GST 18%" and whether it is part of the listed prices. */
  tax: { label: string; included: boolean } | null;
  /** The marketplace currently includes simulated sample data: demo mode is on and demo data exists (§17). */
  demoMode: boolean;
  /** Payments run in Razorpay test mode (no real money is charged). */
  testMode: boolean;
}

export type PricingAudience = "visitor" | "needs-membership" | "member" | "staff" | "demo";

export interface PricingLink {
  href: Route;
  label: string;
}

/** What the pricing page offers the current viewer (never a purchase button for staff, demo accounts or members). */
export interface PricingCta {
  audience: PricingAudience;
  /** One call to action per plan; null when the viewer cannot or need not buy. */
  plans: Record<SubscriptionPlan, PricingLink> | null;
  /** Where a member manages their membership. */
  manage: PricingLink | null;
  /** A plain note above the plans: in place of the purchase buttons, or beside them for visitors while checkout is closed. */
  note: string | null;
}

/** Legal and contact details from the platform settings (§28); missing details are null and omitted. */
export interface CompanyDetailsDTO {
  legalName: string | null;
  address: string | null;
  gstin: string | null;
  supportEmail: string | null;
  supportPhone: string | null;
}
