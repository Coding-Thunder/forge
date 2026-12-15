import { createFormControl } from "react-hook-form";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientMembership } from "@/components/layout/client-viewer";
import { membershipBannerContent, membershipSidebarSummary, membershipStatusHref } from "@/components/layout/membership-banner-content";
import { userMenuLinks } from "@/components/layout/nav";
import { lockedNavPaths } from "@/components/layout/nav-locks";
import { handleActionResult } from "@/components/forms/action-feedback";
import { SERVER_ERROR_KEY, actionErrorLink, applyActionError } from "@/lib/forms";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

/**
 * What people without (or about to lose) a membership see (§18): the shell
 * banner for every state, locked user-menu links, and the "Choose a plan"
 * link on MEMBERSHIP_REQUIRED action errors.
 */

const NOW = new Date("2026-12-14T06:30:00.000Z");

const NONE: ClientMembership = {
  status: "NONE",
  hasAccess: false,
  plan: null,
  source: null,
  periodEnd: null,
  cancelAtPeriodEnd: false,
  renewalDueSoon: false,
  pendingTransactionId: null,
};

function banner(membership: Partial<ClientMembership>, options: { role?: "CLIENT" | "FREELANCER" | "ADMIN" | null; checkoutOpen?: boolean } = {}) {
  return membershipBannerContent(
    { ...NONE, ...membership },
    { role: options.role === undefined ? "FREELANCER" : options.role, checkoutOpen: options.checkoutOpen ?? true, now: NOW },
  );
}

describe("membershipBannerContent", () => {
  it("asks accounts without a membership to choose a plan", () => {
    expect(banner({})).toEqual({
      tone: "warning",
      title: "Become a member to use the marketplace",
      body: "Members find work and send proposals. Your profile, settings and notifications work without a membership.",
      action: { label: "Choose a plan", href: "/membership" },
    });
    expect(banner({}, { role: "CLIENT" })?.body).toContain("post jobs and hire freelancers");
  });

  it("says plainly when checkout is not open yet instead of asking to pay", () => {
    for (const status of ["NONE", "FAILED", "EXPIRED"] as const) {
      const content = banner({ status, periodEnd: status === "EXPIRED" ? "2026-12-01T18:30:00.000Z" : null }, { checkoutOpen: false });
      expect(content?.body, status).toContain(
        "Membership checkout is not open yet. You can finish your profile now and come back here once payments open.",
      );
      expect(content?.action, status).toEqual({ label: "About membership", href: "/membership" });
      expect(JSON.stringify(content), status).not.toMatch(/become a member|choose a plan|renew membership|try again/i);
    }
    expect(banner({}, { checkoutOpen: false })?.title).toBe("The marketplace is for members");
  });

  it("links a pending payment to its status page and never suggests paying again", () => {
    const content = banner({ status: "PENDING", pendingTransactionId: "65f0c0ffee0000000000abcd" });
    expect(content).toMatchObject({ tone: "info", title: "Your payment is being confirmed" });
    expect(content?.action).toEqual({ label: "Check payment status", href: "/membership/status?tx=65f0c0ffee0000000000abcd" });
    expect(content?.body).toContain("You do not need to pay again.");
    expect(banner({ status: "PENDING" })?.action?.href).toBe("/membership");
    expect(membershipStatusHref("a b")).toBe("/membership/status?tx=a%20b");
  });

  it("offers a retry after a failed payment without claiming no money moved", () => {
    const content = banner({ status: "FAILED" });
    expect(content).toMatchObject({ tone: "danger", action: { label: "Try again", href: "/membership" } });
    expect(content?.body).toContain("contact support");
    expect(content?.body).not.toMatch(/no money/i);
  });

  it("dates an ended membership only when the date is in the past", () => {
    expect(banner({ status: "EXPIRED", periodEnd: "2026-12-01T18:30:00.000Z" })?.body).toBe(
      "Your membership ended on 2 Dec 2026. Renew to find work and send proposals again; your profile and settings stay open.",
    );
    // Refunds and revocations end access before the paid period's end date.
    const revoked = banner({ status: "EXPIRED", periodEnd: "2027-01-10T18:30:00.000Z" });
    expect(revoked?.body).toMatch(/^Your membership ended\. /);
    expect(revoked?.action).toEqual({ label: "Renew membership", href: "/membership" });
  });

  it("reminds members whose period ends within 3 days, and confirms a cancellation", () => {
    const dueSoon = banner({ status: "ACTIVE", hasAccess: true, source: "PAYMENT", periodEnd: "2026-12-16T18:30:00.000Z", renewalDueSoon: true });
    expect(dueSoon).toMatchObject({ tone: "info", title: "Your membership ends soon", action: { label: "Renew membership", href: "/dashboard/subscription" } });
    expect(dueSoon?.body).toBe("Your paid period ends on 17 Dec 2026. Nothing renews or is charged automatically, so renew to keep access.");

    const cancelled = banner(
      { status: "ACTIVE", hasAccess: true, periodEnd: "2027-03-31T18:30:00.000Z", cancelAtPeriodEnd: true, renewalDueSoon: true },
      { role: "CLIENT" },
    );
    expect(cancelled).toMatchObject({ title: "Your membership is cancelled", action: { label: "Manage membership", href: "/client/payments" } });
    expect(cancelled?.body).toBe("You keep full access until 1 Apr 2027. You can resume it any time before then.");
  });

  it("never calls a complimentary membership paid, and never asks to renew while checkout is closed", () => {
    const endsSoon = { status: "ACTIVE", hasAccess: true, periodEnd: "2026-12-16T18:30:00.000Z", renewalDueSoon: true } as const;
    const complimentary = banner({ ...endsSoon, source: "COMPLIMENTARY" });
    expect(complimentary?.body).toBe("Your complimentary membership ends on 17 Dec 2026. Nothing is charged automatically; renew to keep access.");
    expect(complimentary?.action).toEqual({ label: "Renew membership", href: "/dashboard/subscription" });

    // Staff grant complimentary memberships while checkout is closed (§21), so these members do reach this state.
    for (const source of ["PAYMENT", "COMPLIMENTARY"] as const) {
      const closed = banner({ ...endsSoon, source }, { checkoutOpen: false, role: "CLIENT" });
      expect(closed?.title, source).toBe("Your membership ends soon");
      expect(closed?.body, source).toBe("Your membership ends on 17 Dec 2026. Membership checkout is not open yet, so renewal opens once payments do.");
      expect(closed?.action, source).toEqual({ label: "Manage membership", href: "/client/payments" });
    }
  });

  it("stays quiet for active members, staff, showcase accounts and accounts without a role", () => {
    expect(banner({ status: "ACTIVE", hasAccess: true, periodEnd: "2027-01-10T18:30:00.000Z" })).toBeNull();
    expect(banner({ status: "STAFF", hasAccess: true })).toBeNull();
    expect(banner({ status: "DEMO", hasAccess: true })).toBeNull();
    expect(banner({}, { role: "ADMIN" })).toBeNull();
    expect(banner({}, { role: null })).toBeNull();
  });

  it("never uses tier names or exclamation marks", () => {
    const states: Partial<ClientMembership>[] = [
      {},
      { status: "PENDING" },
      { status: "FAILED" },
      { status: "EXPIRED", periodEnd: "2026-12-01T18:30:00.000Z" },
      { status: "ACTIVE", hasAccess: true, source: "PAYMENT", periodEnd: "2026-12-16T18:30:00.000Z", renewalDueSoon: true },
      { status: "ACTIVE", hasAccess: true, source: "COMPLIMENTARY", periodEnd: "2026-12-16T18:30:00.000Z", renewalDueSoon: true },
      { status: "ACTIVE", hasAccess: true, periodEnd: "2027-03-31T18:30:00.000Z", cancelAtPeriodEnd: true },
      { status: "ACTIVE", hasAccess: true, source: "COMPLIMENTARY", plan: "MONTHLY", periodEnd: "2027-01-10T18:30:00.000Z" },
      { status: "DEMO", hasAccess: true },
      { status: "STAFF", hasAccess: true },
    ];
    for (const state of states) {
      for (const checkoutOpen of [true, false]) {
        const text = JSON.stringify([
          banner(state, { checkoutOpen }),
          membershipSidebarSummary({ ...NONE, ...state }, "freelancer", { checkoutOpen, now: NOW }),
          membershipSidebarSummary({ ...NONE, ...state }, "client", { checkoutOpen, now: NOW }),
        ]);
        expect(text).not.toMatch(/\b(Pro|Premium)\b/);
        expect(text).not.toMatch(/free plan|escrow|guarantee/i);
        expect(text).not.toContain("!");
      }
    }
  });
});

describe("membershipSidebarSummary", () => {
  function summary(membership: Partial<ClientMembership>, checkoutOpen: boolean, area: "freelancer" | "client" = "freelancer") {
    return membershipSidebarSummary({ ...NONE, ...membership }, area, { checkoutOpen, now: NOW });
  }

  it("offers the next step while checkout is open", () => {
    expect(summary({}, true)).toMatchObject({ title: "No membership yet", action: "Become a member", target: "join", active: false });
    expect(summary({ status: "FAILED" }, true)).toMatchObject({ action: "Try again", target: "join" });
    expect(summary({ status: "EXPIRED", periodEnd: "2026-12-01T18:30:00.000Z" }, true)).toMatchObject({
      detail: "Ended 2 Dec 2026. Renew to find work and send proposals again.",
      action: "Renew membership",
    });
    expect(summary({ status: "PENDING", pendingTransactionId: "65f0c0ffee0000000000abcd" }, false)).toMatchObject({
      action: "Check payment status",
      target: "status",
    });
    expect(
      summary({ status: "ACTIVE", hasAccess: true, source: "PAYMENT", plan: "MONTHLY", periodEnd: "2026-12-16T18:30:00.000Z", renewalDueSoon: true }, true),
    ).toMatchObject({ detail: "Ends 17 Dec 2026. Renew to keep access; nothing is charged automatically.", action: "Renew membership", target: "manage" });
  });

  it("does not invite a payment while checkout is closed", () => {
    for (const status of ["NONE", "FAILED", "EXPIRED"] as const) {
      const closed = summary({ status, periodEnd: status === "EXPIRED" ? "2026-12-01T18:30:00.000Z" : null }, false, "client");
      expect(closed, status).toMatchObject({ action: "About membership", target: "join" });
      expect(closed.detail, status).not.toMatch(/renew|try again/i);
    }
    expect(summary({ status: "EXPIRED", periodEnd: "2026-12-01T18:30:00.000Z" }, false).detail).toBe(
      "Ended 2 Dec 2026. Membership checkout is not open yet. You can finish your profile now and come back here once payments open.",
    );
    expect(summary({}, false)).toMatchObject({
      title: "No membership yet",
      detail: "Membership checkout is not open yet. You can finish your profile now and come back here once payments open.",
      action: "About membership",
    });
    const endsSoon = summary(
      { status: "ACTIVE", hasAccess: true, source: "COMPLIMENTARY", plan: "MONTHLY", periodEnd: "2026-12-16T18:30:00.000Z", renewalDueSoon: true },
      false,
    );
    expect(endsSoon).toMatchObject({ detail: "Ends 17 Dec 2026. Checkout is not open yet.", action: "Manage membership", target: "manage", active: true });
  });

  it("names a complimentary membership and dates an ended one only when the date is in the past", () => {
    expect(summary({ status: "ACTIVE", hasAccess: true, source: "COMPLIMENTARY", plan: "MONTHLY", periodEnd: "2027-01-10T18:30:00.000Z" }, true)).toMatchObject({
      detail: "Complimentary, active until 11 Jan 2027.",
      action: "Manage membership",
    });
    // A refund or revocation ends access before the paid period's end date.
    expect(summary({ status: "EXPIRED", periodEnd: "2027-01-10T18:30:00.000Z" }, true, "client").detail).toBe(
      "Renew to post jobs and hire again.",
    );
  });
});

describe("user menu locks", () => {
  const freelancer = { role: "FREELANCER" as const, username: "meera-nair", onboardingComplete: true };

  it("lists the account links, with the public profile for freelancers", () => {
    expect(userMenuLinks(freelancer).map((link) => String(link.href))).toEqual([
      "/dashboard/profile",
      "/freelancers/meera-nair",
      "/dashboard/settings",
      "/dashboard/subscription",
    ]);
    expect(userMenuLinks({ role: "CLIENT", username: "arjun", onboardingComplete: true }).map((link) => String(link.href))).toEqual([
      "/client/settings",
      "/client/payments",
    ]);
    expect(userMenuLinks({ ...freelancer, onboardingComplete: false }).map((link) => link.title)).toEqual(["Continue account setup"]);
  });

  it("locks only the member-only public profile for accounts without access", () => {
    const paths = userMenuLinks(freelancer).map((link) => String(link.href));
    expect(lockedNavPaths({ membership: { hasAccess: false } }, paths)).toEqual(["/freelancers/meera-nair"]);
    expect(lockedNavPaths({ membership: { hasAccess: true } }, paths)).toEqual([]);
  });
});

describe("MEMBERSHIP_REQUIRED feedback", () => {
  beforeEach(() => {
    toastMock.error.mockClear();
    toastMock.success.mockClear();
  });

  it("links to /membership, keeping a safe page to come back to", () => {
    expect(actionErrorLink({ code: "MEMBERSHIP_REQUIRED" })).toEqual({ label: "About membership", href: "/membership" });
    expect(actionErrorLink({ code: "MEMBERSHIP_REQUIRED" }, "/jobs/react-developer?tab=apply")).toEqual({
      label: "About membership",
      href: "/membership?next=%2Fjobs%2Freact-developer%3Ftab%3Dapply",
    });
    for (const unsafe of ["//evil.example", "https://evil.example", "/\\evil.example", "/membership?next=%2Fjobs"]) {
      expect(actionErrorLink({ code: "MEMBERSHIP_REQUIRED" }, unsafe)?.href, unsafe).toBe("/membership");
    }
    expect(actionErrorLink({ code: "PLAN_LIMIT" })).toBeNull();
    expect(actionErrorLink({ code: "FORBIDDEN" })).toBeNull();
  });

  it("shows the error with an About membership action in the toast", () => {
    const error = { code: "MEMBERSHIP_REQUIRED" as const, message: "An active FORGE membership is required for this. See the membership page for details." };
    expect(handleActionResult({ ok: false, error })).toBe(false);
    expect(toastMock.error).toHaveBeenCalledWith(error.message, { action: { label: "About membership", onClick: expect.any(Function) } });

    handleActionResult({ ok: false, error: { code: "CONFLICT", message: "This changed. Refresh and try again." } });
    expect(toastMock.error).toHaveBeenLastCalledWith("This changed. Refresh and try again.");
  });

  it("puts the error on the form with its code, so FormRootError can add the link", () => {
    const form = createFormControl<{ title: string }>({ defaultValues: { title: "" } });
    applyActionError(form, { code: "MEMBERSHIP_REQUIRED", message: "Membership needed." });
    expect(form.getFieldState(SERVER_ERROR_KEY as "title").error).toMatchObject({ type: "MEMBERSHIP_REQUIRED", message: "Membership needed." });
  });
});
