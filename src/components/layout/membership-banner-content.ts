import type { Route } from "next";
import type { ClientMembership } from "@/components/layout/client-viewer";
import { PATHS, toRoute } from "@/components/layout/nav";
import { SUBSCRIPTION_PLAN_LABELS, type Role } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";

/**
 * What the app shell says about the viewer's membership (Payment Shield,
 * §18): the banner and the sidebar's membership card, as pure functions of
 * the viewer's membership so every state is testable.
 *
 * The banner is shown to CLIENT and FREELANCER accounts only, for: no
 * membership, a pending payment (links to its status page), a failed
 * payment, an ended membership, a membership that ends within 3 days, and a
 * cancelled one. Nothing for active members otherwise, staff or showcase
 * demo accounts.
 *
 * Copy is factual: nothing renews or is charged automatically, pending and
 * failed payments never unlock anything, a complimentary membership is never
 * called paid, and while checkout is closed (`checkoutOpen` false, §21) the
 * copy says so instead of asking to pay or renew.
 */

export type MembershipBannerTone = "info" | "warning" | "danger";

export interface MembershipBannerContent {
  /** "info" for reminders, "warning" when access is missing, "danger" for a failed payment. */
  tone: MembershipBannerTone;
  title: string;
  body: string;
  action: { label: string; href: Route } | null;
}

export interface MembershipBannerContext {
  role: Role | null;
  /** New checkouts can start (`isPaymentsConfigured()`). */
  checkoutOpen: boolean;
  now?: Date;
}

const CHECKOUT_CLOSED = "Membership checkout is not open yet. You can finish your profile now and come back here once payments open.";

/** The end date of an ended membership, only when it is in the past (refunds and revocations end access early). */
function pastEndDate(membership: ClientMembership, now: Date): string | null {
  if (!membership.periodEnd) return null;
  return new Date(membership.periodEnd).getTime() <= now.getTime() ? formatDate(membership.periodEnd) : null;
}

function manageHref(role: "CLIENT" | "FREELANCER"): Route {
  return toRoute(role === "FREELANCER" ? PATHS.freelancer.subscription : PATHS.client.payments);
}

/** `/membership/status?tx=<id>` for a pending checkout, or /membership without one. */
export function membershipStatusHref(pendingTransactionId: string | null): Route {
  return pendingTransactionId
    ? toRoute(`${PATHS.membershipStatus}?tx=${encodeURIComponent(pendingTransactionId)}`)
    : toRoute(PATHS.membership);
}

export function membershipBannerContent(
  membership: ClientMembership,
  { role, checkoutOpen, now = new Date() }: MembershipBannerContext,
): MembershipBannerContent | null {
  if (role !== "CLIENT" && role !== "FREELANCER") return null;
  const what = role === "FREELANCER" ? "find work and send proposals" : "post jobs and hire freelancers";
  const endDate = membership.periodEnd ? formatDate(membership.periodEnd) : null;
  const join = toRoute(PATHS.membership);

  switch (membership.status) {
    case "STAFF":
    case "DEMO":
      return null;
    case "NONE":
      return {
        tone: "warning",
        title: "Become a member to use the marketplace",
        body: checkoutOpen
          ? `Members ${what}. Your profile, settings and notifications work without a membership.`
          : CHECKOUT_CLOSED,
        action: { label: checkoutOpen ? "Choose a plan" : "About membership", href: join },
      };
    case "PENDING":
      return {
        tone: "info",
        title: "Your payment is being confirmed",
        body: "Access starts as soon as Razorpay confirms the payment. You do not need to pay again.",
        action: { label: "Check payment status", href: membershipStatusHref(membership.pendingTransactionId) },
      };
    case "FAILED":
      return {
        tone: "danger",
        title: "Your payment did not go through",
        body: checkoutOpen
          ? "Your membership is not active. You can try again; if your bank shows a charge for the failed payment, contact support."
          : `Your membership is not active. ${CHECKOUT_CLOSED}`,
        action: { label: checkoutOpen ? "Try again" : "About membership", href: join },
      };
    case "EXPIRED": {
      const pastEnd = pastEndDate(membership, now);
      const ended = pastEnd ? ` on ${pastEnd}` : "";
      return {
        tone: "warning",
        title: "Your membership has ended",
        body: checkoutOpen
          ? `Your membership ended${ended}. Renew to ${what} again; your profile and settings stay open.`
          : `Your membership ended${ended}. ${CHECKOUT_CLOSED}`,
        action: { label: checkoutOpen ? "Renew membership" : "About membership", href: join },
      };
    }
    case "ACTIVE":
      if (membership.cancelAtPeriodEnd && endDate) {
        return {
          tone: "info",
          title: "Your membership is cancelled",
          body: `You keep full access until ${endDate}. You can resume it any time before then.`,
          action: { label: "Manage membership", href: manageHref(role) },
        };
      }
      if (membership.renewalDueSoon && endDate) {
        if (!checkoutOpen) {
          return {
            tone: "info",
            title: "Your membership ends soon",
            body: `Your membership ends on ${endDate}. Membership checkout is not open yet, so renewal opens once payments do.`,
            action: { label: "Manage membership", href: manageHref(role) },
          };
        }
        return {
          tone: "info",
          title: "Your membership ends soon",
          body:
            membership.source === "COMPLIMENTARY"
              ? `Your complimentary membership ends on ${endDate}. Nothing is charged automatically; renew to keep access.`
              : `Your paid period ends on ${endDate}. Nothing renews or is charged automatically, so renew to keep access.`,
          action: { label: "Renew membership", href: manageHref(role) },
        };
      }
      return null;
  }
}

/** The sidebar's membership card in the freelancer and client areas. */
export interface MembershipSidebarSummary {
  title: string;
  detail: string;
  /** Link text. */
  action: string;
  /** Highlighted when the viewer can use the marketplace. */
  active: boolean;
  /** Where `action` leads: the area's membership page, /membership, or the pending payment's status page. */
  target: "manage" | "join" | "status";
}

export function membershipSidebarSummary(
  membership: ClientMembership,
  area: "freelancer" | "client",
  { checkoutOpen, now = new Date() }: { checkoutOpen: boolean; now?: Date },
): MembershipSidebarSummary {
  const periodEnd = membership.periodEnd ? formatDate(membership.periodEnd) : null;
  const what = area === "freelancer" ? "find work and send proposals" : "post jobs and hire";
  switch (membership.status) {
    case "ACTIVE": {
      const dueSoon = membership.renewalDueSoon && !membership.cancelAtPeriodEnd;
      let detail = "Active.";
      if (periodEnd && membership.cancelAtPeriodEnd) detail = `Cancelled. Access until ${periodEnd}.`;
      else if (periodEnd && dueSoon) {
        detail = checkoutOpen
          ? `Ends ${periodEnd}. Renew to keep access; nothing is charged automatically.`
          : `Ends ${periodEnd}. Checkout is not open yet.`;
      } else if (periodEnd) {
        detail = membership.source === "COMPLIMENTARY" ? `Complimentary, active until ${periodEnd}.` : `Active until ${periodEnd}.`;
      }
      return {
        title: membership.plan ? SUBSCRIPTION_PLAN_LABELS[membership.plan] : "FORGE membership",
        detail,
        action: dueSoon && checkoutOpen ? "Renew membership" : "Manage membership",
        active: true,
        target: "manage",
      };
    }
    case "DEMO":
      return {
        title: "Showcase account",
        detail: "A sample account in FORGE's simulated marketplace. It works with sample data only and never takes payments.",
        action: "About membership",
        active: true,
        target: "join",
      };
    case "PENDING":
      return {
        title: "Payment pending",
        detail: "We are waiting for Razorpay to confirm your payment. Access starts once it is confirmed.",
        action: "Check payment status",
        active: false,
        target: "status",
      };
    case "FAILED":
      return {
        title: "Payment failed",
        detail: "Your last payment did not go through. If your bank shows a charge for it, contact support.",
        action: checkoutOpen ? "Try again" : "About membership",
        active: false,
        target: "join",
      };
    case "EXPIRED": {
      const pastEnd = pastEndDate(membership, now);
      const ended = pastEnd ? `Ended ${pastEnd}. ` : "";
      return {
        title: "Membership ended",
        detail: checkoutOpen ? `${ended}Renew to ${what} again.` : `${ended}Checkout is not open yet.`,
        action: checkoutOpen ? "Renew membership" : "About membership",
        active: false,
        target: "join",
      };
    }
    case "STAFF":
      return {
        title: "Staff account",
        detail: "Staff accounts do not need a membership.",
        action: "About membership",
        active: true,
        target: "join",
      };
    case "NONE":
      return {
        title: "No membership yet",
        detail: checkoutOpen
          ? `Members can ${what}. Monthly and annual plans, no automatic charges.`
          : `Members can ${what}. Checkout is not open yet.`,
        action: checkoutOpen ? "Become a member" : "About membership",
        active: false,
        target: "join",
      };
  }
}
