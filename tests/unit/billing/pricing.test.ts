import { describe, expect, it } from "vitest";
import type { PlatformPricing } from "@/lib/domain/platform-settings";
import { annualSavings, chargedPricing, chargeFor, introPeriodsLeft, planOption, quotePlan } from "@/server/services/billing/pricing";

/** Membership prices come only from the platform settings (§18, §21). */

const PRICING: PlatformPricing = { currency: "INR", monthly: 9_900, introMonthly: 7_900, introPeriods: 2, annual: 99_900 };
const NO_TAX = { taxRatePercent: 0, pricesIncludeTax: true, gstin: null };
const GST_INCLUDED = { taxRatePercent: 18, pricesIncludeTax: true, gstin: "29ABCDE1234F1Z5" };
const TAX_ADDED = { taxRatePercent: 18, pricesIncludeTax: false, gstin: null };

describe("quotePlan", () => {
  it("charges the introductory monthly price for the first introPeriods monthly payments", () => {
    expect(quotePlan("MONTHLY", PRICING, 0)).toEqual({ plan: "MONTHLY", price: 7_900, regularPrice: 9_900, introApplies: true, introPeriodsLeft: 2 });
    expect(quotePlan("MONTHLY", PRICING, 1)).toMatchObject({ price: 7_900, introApplies: true, introPeriodsLeft: 1 });
  });

  it("charges the regular monthly price once the introductory payments are used", () => {
    expect(quotePlan("MONTHLY", PRICING, 2)).toMatchObject({ price: 9_900, introApplies: false, introPeriodsLeft: 0 });
    expect(quotePlan("MONTHLY", PRICING, 7)).toMatchObject({ price: 9_900, introApplies: false });
  });

  it("never uses an introductory price that is not lower than the regular one", () => {
    expect(quotePlan("MONTHLY", { ...PRICING, introMonthly: 9_900 }, 0)).toMatchObject({ price: 9_900, introApplies: false, introPeriodsLeft: 0 });
    expect(quotePlan("MONTHLY", { ...PRICING, introPeriods: 0 }, 0)).toMatchObject({ price: 9_900, introApplies: false });
  });

  it("charges the annual price for the annual plan, never the introductory one", () => {
    expect(quotePlan("ANNUAL", PRICING, 0)).toEqual({ plan: "ANNUAL", price: 99_900, regularPrice: 99_900, introApplies: false, introPeriodsLeft: 0 });
  });

  it("counts introductory periods left without going negative", () => {
    expect(introPeriodsLeft(PRICING, -3)).toBe(2);
    expect(introPeriodsLeft(PRICING, 5)).toBe(0);
  });
});

describe("annual savings", () => {
  it("is 12 monthly payments minus the annual price, or null without a saving", () => {
    expect(annualSavings(PRICING)).toBe(12 * 9_900 - 99_900);
    expect(annualSavings({ ...PRICING, annual: 12 * 9_900 })).toBeNull();
  });
});

describe("chargeFor", () => {
  it("charges the price as it is without tax", () => {
    expect(chargeFor(9_900, NO_TAX)).toEqual({ total: 9_900, subtotal: 9_900, tax: 0, label: null });
  });

  it("splits the included tax out of the price (integer paise)", () => {
    const charge = chargeFor(9_900, GST_INCLUDED);
    expect(charge.total).toBe(9_900);
    expect(charge.subtotal).toBe(Math.round((9_900 * 100) / 118));
    expect(charge.subtotal + charge.tax).toBe(9_900);
    expect(charge.label).toBe("GST 18%");
  });

  it("adds tax on top when prices exclude it", () => {
    expect(chargeFor(9_900, TAX_ADDED)).toEqual({ total: 11_682, subtotal: 9_900, tax: 1_782, label: "Tax 18%" });
  });
});

describe("planOption", () => {
  it("offers the charged amounts, the period and the per-month figure", () => {
    expect(planOption("MONTHLY", PRICING, 0)).toEqual({
      plan: "MONTHLY",
      price: 7_900,
      regularPrice: 9_900,
      introApplies: true,
      introPeriodsLeft: 2,
      periodLabel: "1 month",
      perMonthEquivalent: 7_900,
      annualSavings: null,
    });
    const annual = planOption("ANNUAL", PRICING, 0);
    expect(annual).toMatchObject({ price: 99_900, periodLabel: "12 months", perMonthEquivalent: Math.round(99_900 / 12) });
    expect(annual.annualSavings).toBe(18_900);
  });

  it("names the real amount, tax included, when tax is added on top", () => {
    const monthly = planOption("MONTHLY", PRICING, 2, TAX_ADDED);
    expect(monthly.price).toBe(11_682);
    const annual = planOption("ANNUAL", PRICING, 2, TAX_ADDED);
    expect(annual.price).toBe(chargeFor(99_900, TAX_ADDED).total);
    expect(annual.annualSavings).toBe(12 * 11_682 - annual.price);
  });

  it("gives the copy the charged prices too", () => {
    expect(chargedPricing(PRICING, TAX_ADDED)).toEqual({
      currency: "INR",
      monthly: 11_682,
      introMonthly: chargeFor(7_900, TAX_ADDED).total,
      introPeriods: 2,
      annual: chargeFor(99_900, TAX_ADDED).total,
    });
    expect(chargedPricing(PRICING, GST_INCLUDED)).toMatchObject({ monthly: 9_900, introMonthly: 7_900, annual: 99_900 });
  });
});
