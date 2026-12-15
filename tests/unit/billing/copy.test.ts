import { describe, expect, it } from "vitest";
import {
  annualSavingsText,
  CHECKOUT_CLOSED_NOTE,
  CHECKOUT_CLOSED_VISITOR_NOTE,
  checkoutStatusHref,
  introOfferText,
  limitsText,
  payButtonLabel,
  RENEWAL_TERMS,
} from "@/components/billing/copy";

/** Membership copy is built from settings and states the terms plainly (§18, §21). */

const PRICING = { monthly: 9_900, introMonthly: 7_900, introPeriods: 2, annual: 99_900 };

describe("billing copy", () => {
  it("describes the introductory offer from the settings", () => {
    expect(introOfferText(PRICING, 2)).toBe("₹79 for each of your first 2 monthly payments, then ₹99 a month");
    expect(introOfferText(PRICING, 1)).toBe("₹79 for your next monthly payment, then ₹99 a month");
    expect(introOfferText({ ...PRICING, introPeriods: 1 }, 1)).toBe("₹79 for your first monthly payment, then ₹99 a month");
    expect(introOfferText(PRICING, 0)).toBeNull();
    expect(introOfferText({ ...PRICING, introMonthly: 9_900 }, 2)).toBeNull();
  });

  it("states real annual savings only", () => {
    expect(annualSavingsText(18_900, 9_900)).toBe("Save ₹189 compared with 12 monthly payments of ₹99");
    expect(annualSavingsText(null, 9_900)).toBeNull();
    expect(annualSavingsText(0, 9_900)).toBeNull();
  });

  it("names the pay button with the amount", () => {
    expect(payButtonLabel(7_900)).toBe("Pay ₹79 with Razorpay");
    expect(payButtonLabel(11_682)).toBe("Pay ₹116.82 with Razorpay");
  });

  it("links to the status page with the transaction and next path", () => {
    expect(checkoutStatusHref("65f0c0ffee0000000000abcd", "/dashboard/jobs?q=react")).toBe(
      "/membership/status?tx=65f0c0ffee0000000000abcd&next=%2Fdashboard%2Fjobs%3Fq%3Dreact",
    );
    expect(checkoutStatusHref("65f0c0ffee0000000000abcd", null)).toBe("/membership/status?tx=65f0c0ffee0000000000abcd");
  });

  it("states the limits and the renewal terms without pressure", () => {
    expect(limitsText({ freelancerProposalsPerMonth: 30, clientOpenJobs: 10 })).toEqual({
      proposals: "Send up to 30 proposals a month",
      openJobs: "Keep up to 10 open jobs at a time",
    });
    const text = [...RENEWAL_TERMS, CHECKOUT_CLOSED_NOTE, CHECKOUT_CLOSED_VISITOR_NOTE].join(" ");
    expect(text).toContain("No automatic charges");
    expect(text).toContain("Membership checkout is not open yet.");
    expect(CHECKOUT_CLOSED_VISITOR_NOTE).toMatch(/^Membership checkout is not open yet\./);
    expect(text).not.toMatch(/!|escrow|guarantee|only \d+ left|hurry/i);
  });
});
