import { describe, expect, it } from "vitest";
import {
  applySettingsPatch,
  legalBusinessName,
  PLATFORM_SETTINGS_DEFAULTS,
  platformSettingsPatchSchema,
  validateSettingsConsistency,
} from "@/lib/domain/platform-settings";

describe("PLATFORM_SETTINGS_DEFAULTS", () => {
  it("matches the documented defaults (docs/ARCHITECTURE.md §8)", () => {
    expect(PLATFORM_SETTINGS_DEFAULTS).toEqual({
      pricing: { currency: "INR", monthly: 9900, introMonthly: 7900, introPeriods: 2, annual: 79900 },
      plans: { member: { freelancerProposalsPerMonth: 60, clientOpenJobs: 20 } },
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
    });
  });
});

describe("platformSettingsPatchSchema", () => {
  it("accepts a partial patch and normalises values", () => {
    const patch = platformSettingsPatchSchema.parse({
      pricing: { monthly: 10900 },
      billing: { gstin: " 27aapfu0939f1zv ", sellerAddress: "  " },
      support: { email: " Help@Forge.Example ", phone: " +91 98765 43210 " },
    });
    expect(patch).toEqual({
      pricing: { monthly: 10900 },
      billing: { gstin: "27AAPFU0939F1ZV", sellerAddress: null },
      support: { email: "help@forge.example", phone: "+91 98765 43210" },
    });
  });

  it.each([
    [{ pricing: { monthly: 50 } }, "pricing.monthly"],
    [{ pricing: { monthly: 99.5 } }, "pricing.monthly"],
    [{ pricing: { currency: "USD" } }, "pricing"],
    [{ plans: { member: { clientOpenJobs: -1 } } }, "plans.member.clientOpenJobs"],
    [{ plans: { member: { freelancerProposalsPerMonth: 0 } } }, "plans.member.freelancerProposalsPerMonth"],
    [{ plans: { premium: { clientOpenJobs: 5 } } }, "plans"],
    [{ billing: { gstin: "NOTAGSTIN" } }, "billing.gstin"],
    [{ billing: { taxRatePercent: 18.555 } }, "billing.taxRatePercent"],
    [{ support: { email: "nope" } }, "support.email"],
    [{ support: { phone: "call me" } }, "support.phone"],
    [{ legal: { reviewed: "yes" } }, "legal.reviewed"],
    [{ legal: { reviewedBy: "adviser" } }, "legal"],
    [{ unknownSection: {} }, ""],
  ])("rejects %j", (input, path) => {
    const result = platformSettingsPatchSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toContain(path);
  });
});

describe("tax rate precision", () => {
  it.each([0, 5, 5.1, 0.07, 12.5, 18, 28, 100])("accepts %s%%", (taxRatePercent) => {
    expect(platformSettingsPatchSchema.safeParse({ billing: { taxRatePercent } }).success).toBe(true);
  });
});

describe("legalBusinessName", () => {
  it("is null for the default brand name and for an empty seller name", () => {
    expect(legalBusinessName(PLATFORM_SETTINGS_DEFAULTS.billing)).toBeNull();
    expect(legalBusinessName({ sellerName: " forge " })).toBeNull();
    expect(legalBusinessName({ sellerName: "  " })).toBeNull();
  });

  it("is the entered legal name otherwise", () => {
    expect(legalBusinessName({ sellerName: " Telos Forge Private Limited " })).toBe("Telos Forge Private Limited");
  });
});

describe("applySettingsPatch and validateSettingsConsistency", () => {
  it("merges nested sections without touching the input", () => {
    const next = applySettingsPatch(PLATFORM_SETTINGS_DEFAULTS, {
      plans: { member: { clientOpenJobs: 25 } },
      features: { demoMode: false },
    });
    expect(next.plans.member).toEqual({ freelancerProposalsPerMonth: 60, clientOpenJobs: 25 });
    expect(PLATFORM_SETTINGS_DEFAULTS.plans.member.clientOpenJobs).toBe(20);
    expect(next.features.demoMode).toBe(false);
    expect(PLATFORM_SETTINGS_DEFAULTS.features.demoMode).toBe(true);
    expect(applySettingsPatch(PLATFORM_SETTINGS_DEFAULTS, { legal: { reviewed: true } }).legal).toEqual({ reviewed: true });
    expect(PLATFORM_SETTINGS_DEFAULTS.legal.reviewed).toBe(false);
  });

  it("accepts the defaults", () => {
    expect(validateSettingsConsistency(PLATFORM_SETTINGS_DEFAULTS)).toEqual({});
  });

  it("flags cross-field problems", () => {
    const next = applySettingsPatch(PLATFORM_SETTINGS_DEFAULTS, {
      pricing: { introMonthly: 12000 },
      plans: { member: { freelancerProposalsPerMonth: 5, clientOpenJobs: 1 } },
    });
    expect(Object.keys(validateSettingsConsistency(next))).toEqual(["pricing.introMonthly"]);
  });
});
