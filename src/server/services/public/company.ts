import "server-only";
import type { PaymentMode } from "@/lib/domain/enums";
import { legalBusinessName, type PlatformSettingsValues } from "@/lib/domain/platform-settings";
import { razorpayConfig } from "@/lib/env";
import { getPlatformSettings } from "@/server/services/settings";
import { hasDemoData } from "@/server/services/settings/demo";
import { buildPricingOverview } from "./pricing";
import type { CompanyDetailsDTO, PricingOverviewDTO } from "./types";

/**
 * Legal and contact details for the company pages (docs/ARCHITECTURE.md §28):
 * exactly what a SUPER_ADMIN entered in /admin/settings (legal name =
 * `billing.sellerName` unless it is still the default brand name, address,
 * GSTIN, support email and phone). Nothing is invented; missing details are
 * null and the pages omit them.
 */
export function companyDetailsFrom(settings: Pick<PlatformSettingsValues, "billing" | "support">): CompanyDetailsDTO {
  const clean = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null);
  return {
    legalName: legalBusinessName(settings.billing),
    address: clean(settings.billing.sellerAddress),
    gstin: clean(settings.billing.gstin),
    supportEmail: clean(settings.support.email),
    supportPhone: clean(settings.support.phone),
  };
}

export async function getCompanyDetails(): Promise<CompanyDetailsDTO> {
  return companyDetailsFrom(await getPlatformSettings());
}

/** What the company and policy pages state about how FORGE is set up, from the current settings. */
export interface SiteFactsDTO {
  company: CompanyDetailsDTO;
  pricing: PricingOverviewDTO;
  /** The marketplace currently includes simulated sample data: demo mode is on and demo data exists (§17). */
  demoMode: boolean;
  /** An adviser reviewed the policy pages (`legal.reviewed`); while false they show the draft notice. */
  legalReviewed: boolean;
  milestonePaymentsMode: PaymentMode;
  withdrawalsEnabled: boolean;
}

export async function getSiteFacts(): Promise<SiteFactsDTO> {
  const [settings, demoData] = await Promise.all([getPlatformSettings(), hasDemoData()]);
  return {
    company: companyDetailsFrom(settings),
    pricing: buildPricingOverview(settings, { testMode: razorpayConfig()?.mode === "test", demoData }),
    demoMode: settings.features.demoMode && demoData,
    legalReviewed: settings.legal.reviewed,
    milestonePaymentsMode: settings.features.milestonePaymentsMode,
    withdrawalsEnabled: settings.features.withdrawalsEnabled,
  };
}
