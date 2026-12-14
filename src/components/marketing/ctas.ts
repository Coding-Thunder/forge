import type { Route } from "next";
import { dashboardHrefFor, dashboardLabelFor, type DashboardSubject } from "@/components/layout/nav";

/** Calls to action shared by the marketing pages (isomorphic). */

export interface MarketingLink {
  href: Route;
  label: string;
}

export const JOIN_AS_FREELANCER: MarketingLink = { href: "/register?role=freelancer", label: "Join as a freelancer" };
export const HIRE_TALENT: MarketingLink = { href: "/register?role=client", label: "Hire talent" };

/**
 * Where to start: visitors join as a freelancer or hire talent; signed-in
 * viewers get the one link the header gives them (their dashboard, setup or
 * the membership page, §18; never "Become a member" while checkout is closed).
 */
export function startLinksFor(viewer: DashboardSubject | null, { checkoutOpen }: { checkoutOpen: boolean }): MarketingLink[] {
  if (!viewer) return [JOIN_AS_FREELANCER, HIRE_TALENT];
  return [{ href: dashboardHrefFor(viewer), label: dashboardLabelFor(viewer, { checkoutOpen }) }];
}
