import "server-only";
import { legalBusinessName, type PlatformSettingsPatchInput, type PlatformSettingsValues } from "@/lib/domain/platform-settings";
import type { AdminSettingsFormValues } from "@/lib/validation/admin";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { ConflictError, ForbiddenError } from "@/server/errors";
import {
  getPlatformSettings,
  invalidatePlatformSettingsCache,
  updatePlatformSettings,
  type PlatformSettingsDTO,
} from "@/server/services/settings";
import { assertAdminPermission, type AdminViewer } from "./shared";

/**
 * /admin/settings (F8). ADMIN reads, SUPER_ADMIN edits. Writes go through
 * A1's `updatePlatformSettings` with the version the editor loaded; a stale
 * version becomes "Settings changed since you opened this page".
 */

export const SETTINGS_STALE_MESSAGE = "Settings changed since you opened this page. Reload to see the latest values, then try again.";

export type ReadinessState = "done" | "missing";

export interface ReadinessItemDTO {
  key: "sellerName" | "sellerAddress" | "gstin" | "supportEmail" | "supportPhone" | "legalReviewed";
  label: string;
  state: ReadinessState;
  /** What is shown publicly, or what to do. */
  detail: string;
  optional: boolean;
}

/**
 * §28 "Website verification readiness": the legal and contact details the
 * public pages show. Pages omit what is missing; this lists what to fill in.
 */
export function websiteReadiness(values: PlatformSettingsValues): ReadinessItemDTO[] {
  const { billing, support, legal } = values;
  const legalName = legalBusinessName(billing);
  return [
    {
      key: "sellerName",
      label: "Legal business name",
      state: legalName ? "done" : "missing",
      detail: legalName
        ? `Shown as "${legalName}".`
        : billing.sellerName.trim()
          ? `"${billing.sellerName.trim()}" is the brand name, so the public pages show no legal name. Add the registered legal name.`
          : "Add the registered legal name.",
      optional: false,
    },
    {
      key: "sellerAddress",
      label: "Registered address",
      state: billing.sellerAddress ? "done" : "missing",
      detail: billing.sellerAddress
        ? "Printed on invoices and shown on the contact, about and policy pages, in the site footer and in the home page's structured data."
        : "Add the registered business address.",
      optional: false,
    },
    {
      key: "gstin",
      label: "GSTIN",
      state: billing.gstin ? "done" : "missing",
      detail: billing.gstin ? `Shown as ${billing.gstin}.` : "Add it if the business is registered for GST.",
      optional: true,
    },
    {
      key: "supportEmail",
      label: "Support email",
      state: support.email ? "done" : "missing",
      detail: support.email ? `Shown as ${support.email}.` : "Add the address members can write to.",
      optional: false,
    },
    {
      key: "supportPhone",
      label: "Support phone",
      state: support.phone ? "done" : "missing",
      detail: support.phone
        ? `Shown as ${support.phone}.`
        : "Add a phone number for the contact, about and policy pages, the site footer and the home page's structured data.",
      optional: false,
    },
    {
      key: "legalReviewed",
      label: "Legal pages reviewed by your adviser",
      state: legal.reviewed ? "done" : "missing",
      detail: legal.reviewed
        ? "The terms, privacy, refund and shipping pages show no draft notice."
        : "Have an adviser review the terms, privacy, refund and shipping pages, then switch on \"Legal pages reviewed\". Until then each page shows a draft notice.",
      optional: false,
    },
  ];
}

export interface AdminSettingsDTO {
  settings: PlatformSettingsDTO;
  canEdit: boolean;
  readiness: ReadinessItemDTO[];
}

export async function getAdminSettings(viewer: AdminViewer): Promise<AdminSettingsDTO> {
  assertAdminPermission(viewer, "admin.settings.read");
  // Read through the cache after clearing it, so the editor starts from the latest version.
  invalidatePlatformSettingsCache();
  const settings = await getPlatformSettings();
  return { settings, canEdit: can(viewer.role, "admin.settings.manage"), readiness: websiteReadiness(settings) };
}

/** The form's values as a settings patch (empty optional text becomes null). */
export function settingsPatchFromForm(values: AdminSettingsFormValues): PlatformSettingsPatchInput {
  return {
    pricing: {
      monthly: values.pricing.monthly,
      introMonthly: values.pricing.introMonthly,
      introPeriods: values.pricing.introPeriods,
      annual: values.pricing.annual,
    },
    plans: {
      member: {
        freelancerProposalsPerMonth: values.plans.member.freelancerProposalsPerMonth,
        clientOpenJobs: values.plans.member.clientOpenJobs,
      },
    },
    features: { ...values.features },
    billing: {
      sellerName: values.billing.sellerName,
      sellerAddress: values.billing.sellerAddress || null,
      gstin: values.billing.gstin || null,
      taxRatePercent: values.billing.taxRatePercent,
      pricesIncludeTax: values.billing.pricesIncludeTax,
    },
    support: { email: values.support.email || null, phone: values.support.phone || null },
    legal: { reviewed: values.legal.reviewed },
  };
}

export async function saveAdminSettings(actor: Actor, values: AdminSettingsFormValues): Promise<PlatformSettingsDTO> {
  if (!can(actor.role, "admin.settings.manage")) throw new ForbiddenError("Only a super admin can change platform settings.");
  try {
    return await updatePlatformSettings(actor, settingsPatchFromForm(values), values.expectedVersion);
  } catch (error) {
    if (error instanceof ConflictError) throw new ConflictError(SETTINGS_STALE_MESSAGE);
    throw error;
  }
}
