import { describe, expect, it } from "vitest";
import { introText, perMonthText, savingsText, taxText } from "@/components/marketing/pricing-copy";
import type { MembershipStatus, Role } from "@/lib/domain/enums";
import { PLATFORM_SETTINGS_DEFAULTS, type PlatformSettingsValues } from "@/lib/domain/platform-settings";
import { buildPricingOverview, pricingCtaFor, type PricingViewer } from "@/server/services/public/pricing";

/** Pricing page figures and calls to action (docs/ARCHITECTURE.md §18). */

function settingsWith(overrides: {
  pricing?: Partial<PlatformSettingsValues["pricing"]>;
  billing?: Partial<PlatformSettingsValues["billing"]>;
  features?: Partial<PlatformSettingsValues["features"]>;
  limits?: Partial<PlatformSettingsValues["plans"]["member"]>;
}): PlatformSettingsValues {
  const base = PLATFORM_SETTINGS_DEFAULTS;
  return {
    ...base,
    pricing: { ...base.pricing, ...overrides.pricing },
    billing: { ...base.billing, ...overrides.billing },
    features: { ...base.features, ...overrides.features },
    plans: { member: { ...base.plans.member, ...overrides.limits } },
  };
}

describe("buildPricingOverview", () => {
  it("uses the default prices with real savings arithmetic", () => {
    const overview = buildPricingOverview(settingsWith({}), { testMode: false, demoData: true });
    expect(overview.monthly).toEqual({ plan: "MONTHLY", price: 9900, periodLabel: "1 month" });
    expect(overview.annual).toEqual({ plan: "ANNUAL", price: 79900, periodLabel: "12 months" });
    expect(overview.intro).toEqual({ price: 7900, periods: 2 });
    // 12 × ₹99 − ₹799 = ₹389, 32.7 % of ₹1,188 (rounded down).
    expect(overview.annualSavings).toBe(38900);
    expect(overview.annualSavingsPercent).toBe(32);
    // ₹799 / 12 = ₹66.583…
    expect(overview.annualPerMonth).toBe(6658);
    expect(overview.limits).toEqual({ freelancerProposalsPerMonth: 60, clientOpenJobs: 20 });
    expect(overview.tax).toBeNull();
    expect(overview.demoMode).toBe(true);
    expect(overview.testMode).toBe(false);
  });

  it("notes sample data only while demo mode is on and the database holds demo data", () => {
    expect(buildPricingOverview(settingsWith({}), { testMode: false, demoData: false }).demoMode).toBe(false);
    expect(buildPricingOverview(settingsWith({ features: { demoMode: false } }), { testMode: false, demoData: true }).demoMode).toBe(false);
  });

  it("follows changed prices and limits", () => {
    const overview = buildPricingOverview(
      settingsWith({
        pricing: { monthly: 14900, introMonthly: 9900, introPeriods: 1, annual: 119900 },
        limits: { freelancerProposalsPerMonth: 40, clientOpenJobs: 5 },
        features: { demoMode: false },
      }),
      { testMode: true, demoData: true },
    );
    expect(overview.monthly.price).toBe(14900);
    expect(overview.annual.price).toBe(119900);
    expect(overview.intro).toEqual({ price: 9900, periods: 1 });
    expect(overview.annualSavings).toBe(12 * 14900 - 119900);
    expect(overview.annualSavingsPercent).toBe(Math.floor(((12 * 14900 - 119900) * 100) / (12 * 14900)));
    expect(overview.annualPerMonth).toBe(Math.round(119900 / 12));
    expect(overview.limits).toEqual({ freelancerProposalsPerMonth: 40, clientOpenJobs: 5 });
    expect(overview.demoMode).toBe(false);
    expect(overview.testMode).toBe(true);
  });

  it("shows no saving when the annual price does not save anything", () => {
    const overview = buildPricingOverview(settingsWith({ pricing: { monthly: 5000, annual: 60000 } }), { testMode: false, demoData: true });
    expect(overview.annualSavings).toBeNull();
    expect(overview.annualSavingsPercent).toBeNull();
    expect(savingsText(overview)).toBeNull();
  });

  it("shows no introductory offer when it would not be cheaper or covers no payments", () => {
    expect(buildPricingOverview(settingsWith({ pricing: { introMonthly: 9900 } }), { testMode: false, demoData: true }).intro).toBeNull();
    expect(buildPricingOverview(settingsWith({ pricing: { introPeriods: 0 } }), { testMode: false, demoData: true }).intro).toBeNull();
  });

  it("names the charged amounts when tax is added on top", () => {
    const overview = buildPricingOverview(
      settingsWith({ billing: { taxRatePercent: 18, pricesIncludeTax: false, gstin: "27AAAPL1234C1ZV" } }),
      { testMode: false, demoData: true },
    );
    expect(overview.monthly.price).toBe(9900 + 1782);
    expect(overview.annual.price).toBe(79900 + 14382);
    expect(overview.intro).toEqual({ price: 7900 + 1422, periods: 2 });
    expect(overview.annualSavings).toBe(12 * (9900 + 1782) - (79900 + 14382));
    expect(overview.tax).toEqual({ label: "GST 18%", included: false });
  });

  it("keeps the listed prices when tax is included", () => {
    const overview = buildPricingOverview(settingsWith({ billing: { taxRatePercent: 18, pricesIncludeTax: true } }), { testMode: false, demoData: true });
    expect(overview.monthly.price).toBe(9900);
    expect(overview.tax).toEqual({ label: "Tax 18%", included: true });
  });
});

describe("pricing copy", () => {
  const overview = buildPricingOverview(settingsWith({}), { testMode: false, demoData: true });

  it("states the offer, the savings and the monthly equivalent from the figures", () => {
    expect(introText(overview)).toBe("₹79 for each of your first 2 monthly payments, then ₹99 a month");
    expect(savingsText(overview)).toBe("Save ₹389 (32%) compared with 12 monthly payments of ₹99");
    expect(perMonthText(overview)).toBe("Works out at ₹66.58 a month");
  });

  it("explains tax", () => {
    expect(taxText(overview)).toBe("Prices are in Indian rupees (INR). No tax is added at checkout.");
    const taxed = buildPricingOverview(settingsWith({ billing: { taxRatePercent: 18, gstin: "27AAAPL1234C1ZV" } }), { testMode: false, demoData: true });
    expect(taxText(taxed)).toBe("Prices are in Indian rupees (INR) and include GST 18%. Your invoice shows the tax separately.");
  });
});

describe("pricingCtaFor", () => {
  const OPEN = { checkoutOpen: true };
  const CLOSED = { checkoutOpen: false };
  function viewer(role: Role | null, status: MembershipStatus, extra: Partial<PricingViewer> = {}): PricingViewer {
    const hasAccess = status === "ACTIVE" || status === "STAFF" || status === "DEMO";
    return { role, isDemo: false, membership: { status, hasAccess }, ...extra };
  }

  it("sends visitors to registration", () => {
    const cta = pricingCtaFor(null, OPEN);
    expect(cta.audience).toBe("visitor");
    expect(cta.plans?.MONTHLY.href).toBe("/register");
    expect(cta.plans?.ANNUAL.href).toBe("/register");
    expect(cta.manage).toBeNull();
    expect(cta.note).toBeNull();
  });

  it("still sends visitors to registration while checkout is closed, and tells them it is not open yet", () => {
    const cta = pricingCtaFor(null, CLOSED);
    expect(cta).toMatchObject({
      audience: "visitor",
      plans: { MONTHLY: { href: "/register", label: "Create an account" }, ANNUAL: { href: "/register", label: "Create an account" } },
      manage: null,
    });
    expect(cta.note).toBe(
      "Membership checkout is not open yet. You can create an account and set up your profile now, and buy a membership once payments open.",
    );
    expect(cta.note).not.toMatch(/choose a plan|try again/i);
  });

  it.each(["NONE", "PENDING", "FAILED", "EXPIRED"] as const)(
    "sends a %s account to /membership with the plan preselected",
    (status) => {
      for (const role of ["FREELANCER", "CLIENT", null] as const) {
        const cta = pricingCtaFor(viewer(role, status), OPEN);
        expect(cta.audience).toBe("needs-membership");
        expect(cta.plans?.MONTHLY.href).toBe("/membership?plan=MONTHLY");
        expect(cta.plans?.ANNUAL.href).toBe("/membership?plan=ANNUAL");
        expect(cta.manage).toBeNull();
      }
    },
  );

  it("explains expired, pending and failed memberships", () => {
    expect(pricingCtaFor(viewer("FREELANCER", "NONE"), OPEN).note).toBeNull();
    expect(pricingCtaFor(viewer("FREELANCER", "EXPIRED"), OPEN).note).toMatch(/ended/);
    expect(pricingCtaFor(viewer("FREELANCER", "PENDING"), OPEN).note).toMatch(/being processed/);
    expect(pricingCtaFor(viewer("CLIENT", "FAILED"), OPEN).note).toMatch(/did not go through/);
  });

  it.each(["NONE", "FAILED", "EXPIRED"] as const)(
    "offers a %s account no plan button and the closed-checkout sentence while checkout is closed",
    (status) => {
      const cta = pricingCtaFor(viewer("FREELANCER", status), CLOSED);
      expect(cta).toMatchObject({ audience: "needs-membership", plans: null, manage: null });
      expect(cta.note).toBe("Membership checkout is not open yet. Your account is saved, so you can come back here once payments open.");
      expect(cta.note).not.toMatch(/choose a plan|try again/i);
    },
  );

  it("keeps the pending note while checkout is closed, and never closes anything for members, staff or demo accounts", () => {
    for (const role of ["FREELANCER", "CLIENT", null] as const) {
      const pending = pricingCtaFor(viewer(role, "PENDING"), CLOSED);
      expect(pending).toMatchObject({ audience: "needs-membership", plans: null, manage: null });
      expect(pending.note).toMatch(/being processed/);
    }
    expect(pricingCtaFor(viewer("CLIENT", "ACTIVE"), CLOSED)).toMatchObject({ audience: "member", manage: { href: "/client/payments" } });
    expect(pricingCtaFor(viewer("ADMIN", "STAFF"), CLOSED)).toMatchObject({ audience: "staff", plans: null });
    const demo = pricingCtaFor(viewer("FREELANCER", "DEMO", { isDemo: true }), CLOSED);
    expect(demo).toMatchObject({ audience: "demo", plans: null, manage: null });
    expect(demo.note).toMatch(/cannot buy a membership/);
  });

  it("lets members manage their membership instead of buying again", () => {
    const freelancer = pricingCtaFor(viewer("FREELANCER", "ACTIVE"), OPEN);
    expect(freelancer).toMatchObject({ audience: "member", plans: null, manage: { href: "/dashboard/subscription" } });
    const client = pricingCtaFor(viewer("CLIENT", "ACTIVE"), OPEN);
    expect(client).toMatchObject({ audience: "member", plans: null, manage: { href: "/client/payments" } });
  });

  it("never offers a purchase to staff or demo accounts", () => {
    for (const role of ["ADMIN", "SUPER_ADMIN"] as const) {
      const cta = pricingCtaFor(viewer(role, "STAFF"), OPEN);
      expect(cta).toMatchObject({ audience: "staff", plans: null, manage: null });
      expect(cta.note).toMatch(/do not need a membership/);
    }
    const demo = pricingCtaFor(viewer("FREELANCER", "DEMO", { isDemo: true }), OPEN);
    expect(demo).toMatchObject({ audience: "demo", plans: null, manage: null });
  });
});
