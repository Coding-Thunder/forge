import "server-only";
import type { PaymentMode } from "@/lib/domain/enums";
import type { PlatformSettingsValues } from "@/lib/domain/platform-settings";
import { razorpayConfig } from "@/lib/env";
import { getPlatformSettings } from "@/server/services/settings";
import { buildPricingOverview } from "./pricing";
import type { CompanyDetailsDTO, PricingOverviewDTO } from "./types";

/**
 * Legal and contact details for the company pages (docs/ARCHITECTURE.md §28):
 * exactly what a SUPER_ADMIN entered in /admin/settings (legal name =
 * `billing.sellerName`, address, GSTIN, support email and phone). Nothing is
 * invented; missing details are null and the pages omit them.
 */
export function companyDetailsFrom(settings: Pick<PlatformSettingsValues, "billing" | "support">): CompanyDetailsDTO {
  const clean = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null);
  return {
    legalName: clean(settings.billing.sellerName),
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
  /** The marketplace currently includes simulated sample data (§17). */
  demoMode: boolean;
  milestonePaymentsMode: PaymentMode;
  withdrawalsEnabled: boolean;
}

export async function getSiteFacts(): Promise<SiteFactsDTO> {
  const settings = await getPlatformSettings();
  return {
    company: companyDetailsFrom(settings),
    pricing: buildPricingOverview(settings, { testMode: razorpayConfig()?.mode === "test" }),
    demoMode: settings.features.demoMode,
    milestonePaymentsMode: settings.features.milestonePaymentsMode,
    withdrawalsEnabled: settings.features.withdrawalsEnabled,
  };
}
