import type { Route } from "next";
import { SUBSCRIPTION_PLANS, type Role, type SubscriptionPlan } from "@/lib/domain/enums";
import { postAuthRedirect, safeNextPath } from "@/server/auth/redirects";

/**
 * Where the membership pages send someone once their membership is active
 * (docs/ARCHITECTURE.md §18): a safe `?next=` path the role can open (never a
 * membership page, so checkout cannot loop), /onboarding while setup is
 * unfinished, or the role's home.
 */
export function membershipNextPath(
  viewer: { role: Role | null; onboardingComplete: boolean },
  rawNext: string | null | undefined,
): Route {
  const safe = safeNextPath(rawNext);
  const pathname = safe ? (safe.split(/[?#]/)[0] ?? "") : "";
  const usable = safe && pathname !== "/membership" && !pathname.startsWith("/membership/") ? safe : null;
  return postAuthRedirect({ role: viewer.role, onboardingComplete: viewer.onboardingComplete, membership: { hasAccess: true } }, usable);
}

/** `?plan=monthly|annual` (any case) → the plan, or undefined. */
export function planFromQuery(value: string | null | undefined): SubscriptionPlan | undefined {
  if (!value) return undefined;
  const upper = value.trim().toUpperCase();
  return SUBSCRIPTION_PLANS.find((plan) => plan === upper);
}

/** The first value of a search parameter. */
export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
