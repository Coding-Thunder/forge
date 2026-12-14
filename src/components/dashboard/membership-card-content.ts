import type { Route } from "next";
import type { ClientMembership } from "@/components/layout/client-viewer";
import { PATHS, toRoute } from "@/components/layout/nav";
import { SUBSCRIPTION_PLAN_LABELS } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";

/**
 * What the dashboard's membership card says (pure, so every state is
 * testable). The viewer's membership is display only here: access was
 * already decided by the page guard (Payment Shield, §18).
 *
 * "Renew membership" appears when the paid period ends soon or the
 * membership is cancelled, and leads to the area's membership page. While
 * checkout is closed (§21) the card says so and offers "Manage membership"
 * instead. Nothing renews or is charged automatically, and a complimentary
 * membership is never called paid.
 */

export type DashboardArea = "freelancer" | "client";

export interface MembershipCardAction {
  label: string;
  href: Route;
  /** Renewal is the next step (primary button); otherwise a quiet link. */
  emphasis: "primary" | "secondary";
}

export interface MembershipCardContent {
  title: string;
  detail: string;
  action: MembershipCardAction | null;
}

export function membershipManageHref(area: DashboardArea): Route {
  return toRoute(area === "freelancer" ? PATHS.freelancer.subscription : PATHS.client.payments);
}

export function membershipCardContent(
  membership: ClientMembership,
  area: DashboardArea,
  { checkoutOpen }: { checkoutOpen: boolean },
): MembershipCardContent {
  const manage = membershipManageHref(area);
  const periodEnd = membership.periodEnd ? formatDate(membership.periodEnd) : null;

  switch (membership.status) {
    case "ACTIVE": {
      const title = membership.plan ? SUBSCRIPTION_PLAN_LABELS[membership.plan] : "FORGE membership";
      const renewal: MembershipCardAction = checkoutOpen
        ? { label: "Renew membership", href: manage, emphasis: "primary" }
        : { label: "Manage membership", href: manage, emphasis: "secondary" };
      if (membership.cancelAtPeriodEnd && periodEnd) {
        return {
          title,
          detail: checkoutOpen
            ? `Cancelled. You keep access until ${periodEnd}. Renew or resume it to keep using FORGE after that.`
            : `Cancelled. You keep access until ${periodEnd}. You can resume it before then; checkout is not open yet.`,
          action: renewal,
        };
      }
      if (membership.renewalDueSoon && periodEnd) {
        return {
          title,
          detail: checkoutOpen
            ? `Ends on ${periodEnd}. Nothing renews or is charged automatically, so renew to keep access.`
            : `Ends on ${periodEnd}. Checkout is not open yet, so renewal opens once payments do.`,
          action: renewal,
        };
      }
      return {
        title,
        detail: periodEnd
          ? membership.source === "COMPLIMENTARY"
            ? `Complimentary, active until ${periodEnd}.`
            : `Active until ${periodEnd}.`
          : "Active.",
        action: { label: "Manage membership", href: manage, emphasis: "secondary" },
      };
    }
    case "DEMO":
      return {
        title: "Showcase account",
        detail: "A sample account in FORGE's simulated marketplace. It works with sample data only and never takes payments.",
        action: null,
      };
    case "STAFF":
      return { title: "Staff account", detail: "Staff accounts do not need a membership.", action: null };
    case "PENDING":
    case "FAILED":
    case "EXPIRED":
    case "NONE":
      return {
        title: "No active membership",
        detail: "Members can use the marketplace. See your options on the membership page.",
        action: { label: "View membership", href: toRoute(PATHS.membership), emphasis: "primary" },
      };
  }
}
