import { describe, expect, it } from "vitest";
import { membershipCardContent, membershipManageHref, type DashboardArea } from "@/components/dashboard/membership-card-content";
import type { ClientMembership } from "@/components/layout/client-viewer";
import { MEMBERSHIP_STATUSES } from "@/lib/domain/enums";

/** 10 Jan 2027, 23:59:59 in India. */
const PERIOD_END = "2027-01-10T18:29:59.999Z";

function membership(overrides: Partial<ClientMembership> = {}): ClientMembership {
  return {
    status: "ACTIVE",
    hasAccess: true,
    plan: "MONTHLY",
    source: "PAYMENT",
    periodEnd: PERIOD_END,
    cancelAtPeriodEnd: false,
    renewalDueSoon: false,
    pendingTransactionId: null,
    ...overrides,
  };
}

const AREAS = ["freelancer", "client"] as const satisfies readonly DashboardArea[];
const open = { checkoutOpen: true };
const closed = { checkoutOpen: false };

describe("membershipCardContent", () => {
  it("leads each area to its own membership page", () => {
    expect(membershipManageHref("freelancer")).toBe("/dashboard/subscription");
    expect(membershipManageHref("client")).toBe("/client/payments");
  });

  it("shows the plan and when an active membership ends", () => {
    expect(membershipCardContent(membership(), "freelancer", open)).toEqual({
      title: "Monthly membership",
      detail: "Active until 10 Jan 2027.",
      action: { label: "Manage membership", href: "/dashboard/subscription", emphasis: "secondary" },
    });
    expect(membershipCardContent(membership({ plan: "ANNUAL" }), "client", open)).toMatchObject({
      title: "Annual membership",
      action: { label: "Manage membership", href: "/client/payments", emphasis: "secondary" },
    });
  });

  it("never calls a complimentary membership paid", () => {
    const content = membershipCardContent(membership({ source: "COMPLIMENTARY" }), "freelancer", open);
    expect(content.detail).toBe("Complimentary, active until 10 Jan 2027.");
    expect(`${content.title} ${content.detail}`).not.toMatch(/paid/i);
  });

  it.each(AREAS)("offers renewal when the membership ends soon (%s)", (area) => {
    const content = membershipCardContent(membership({ renewalDueSoon: true }), area, open);
    expect(content.action).toEqual({ label: "Renew membership", href: membershipManageHref(area), emphasis: "primary" });
    expect(content.detail).toBe("Ends on 10 Jan 2027. Nothing renews or is charged automatically, so renew to keep access.");
  });

  it.each(AREAS)("offers renewal when the membership is cancelled (%s)", (area) => {
    const content = membershipCardContent(membership({ cancelAtPeriodEnd: true, renewalDueSoon: true }), area, open);
    expect(content.action).toEqual({ label: "Renew membership", href: membershipManageHref(area), emphasis: "primary" });
    expect(content.detail).toMatch(/^Cancelled\. You keep access until 10 Jan 2027\./);
  });

  it("does not offer renewal while checkout is closed", () => {
    for (const state of [{ renewalDueSoon: true }, { cancelAtPeriodEnd: true }]) {
      const content = membershipCardContent(membership(state), "client", closed);
      expect(content.action).toEqual({ label: "Manage membership", href: "/client/payments", emphasis: "secondary" });
      expect(content.detail).toMatch(/checkout is not open yet/i);
    }
  });

  it("names the membership when the plan or period end is unknown", () => {
    expect(membershipCardContent(membership({ plan: null, periodEnd: null }), "freelancer", open)).toMatchObject({
      title: "FORGE membership",
      detail: "Active.",
    });
    expect(membershipCardContent(membership({ periodEnd: null, renewalDueSoon: true }), "freelancer", open).action).toMatchObject({
      label: "Manage membership",
    });
  });

  it("describes showcase and staff accounts without payment actions", () => {
    const showcase = membershipCardContent(membership({ status: "DEMO", plan: null, source: null, periodEnd: null }), "freelancer", open);
    expect(showcase.title).toBe("Showcase account");
    expect(showcase.action).toBeNull();
    expect(showcase.detail).not.toMatch(/verified|paid/i);

    const staff = membershipCardContent(membership({ status: "STAFF", plan: null, source: null, periodEnd: null }), "client", open);
    expect(staff).toMatchObject({ title: "Staff account", action: null });
  });

  it.each(["PENDING", "FAILED", "EXPIRED", "NONE"] as const)("points a %s membership to the membership page", (status) => {
    const content = membershipCardContent(membership({ status, hasAccess: false }), "freelancer", open);
    expect(content).toMatchObject({
      title: "No active membership",
      action: { label: "View membership", href: "/membership", emphasis: "primary" },
    });
  });

  it("keeps the wording plain in every state", () => {
    for (const status of MEMBERSHIP_STATUSES) {
      for (const flags of [{}, { renewalDueSoon: true }, { cancelAtPeriodEnd: true }, { source: "COMPLIMENTARY" as const }]) {
        for (const area of AREAS) {
          for (const checkout of [open, closed]) {
            const content = membershipCardContent(membership({ status, ...flags }), area, checkout);
            const text = `${content.title} ${content.detail} ${content.action?.label ?? ""}`;
            expect(text).not.toMatch(/!|\bpro\b|premium|free plan|escrow|guarantee|auto-?renew/i);
            expect(content.title).toMatch(/^[A-Z]/);
          }
        }
      }
    }
  });
});
