import "server-only";
import type { Route } from "next";
import { getRequestHeaders } from "@/server/security/ip";
import { isAdminRole, type Role } from "./rbac";

/**
 * Redirect helpers shared by auth pages, guards and server actions.
 *
 * - `safeNextPath(next)` accepts only same-origin relative paths ("/jobs?q=x"),
 *   never protocol-relative ("//evil.example") or absolute URLs, API routes
 *   or the auth pages themselves (to avoid loops). Returns null otherwise.
 * - `postAuthRedirect(viewer, next)`: where to go after signing in or up
 *   (CLIENT and FREELANCER accounts without membership access go to
 *   /membership first, §18).
 * - `getCurrentPathname()` / `getCurrentPath()` read the headers that
 *   src/proxy.ts sets on every page request.
 */

export const PATHNAME_HEADER = "x-forge-pathname";
export const SEARCH_HEADER = "x-forge-search";

const NEXT_PATH_BASE = "http://next-path.invalid";
const MAX_NEXT_LENGTH = 2048;
const AUTH_PAGES = new Set(["/login", "/register", "/forgot-password", "/reset-password", "/verify-email"]);

/** Typed-routes escape hatch for paths built from known route patterns. */
export function asRoute(path: string): Route {
  return path as Route;
}

export function safeNextPath(next: string | null | undefined): string | null {
  if (typeof next !== "string") return null;
  const value = next.trim();
  if (!value || value.length > MAX_NEXT_LENGTH) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  // Backslashes and control characters are normalised differently by browsers.
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value, NEXT_PATH_BASE);
  } catch {
    return null;
  }
  if (url.origin !== NEXT_PATH_BASE) return null;
  const pathname = url.pathname;
  if (pathname === "/api" || pathname.startsWith("/api/")) return null;
  if (AUTH_PAGES.has(pathname.replace(/\/+$/, "") || "/")) return null;
  return `${pathname}${url.search}${url.hash}`;
}

export function homePathForRole(role: Role | null | undefined): Route {
  switch (role) {
    case "FREELANCER":
      return asRoute("/dashboard");
    case "CLIENT":
      return asRoute("/client/dashboard");
    case "ADMIN":
    case "SUPER_ADMIN":
      return asRoute("/admin");
    default:
      return asRoute("/onboarding");
  }
}

function startsWithSegment(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Whether a role can open `path` at all (keeps `next` from sending people to a 403). */
function isPathForRole(path: string, role: Role | null): boolean {
  const pathname = new URL(path, NEXT_PATH_BASE).pathname;
  if (startsWithSegment(pathname, "/admin")) return isAdminRole(role);
  if (startsWithSegment(pathname, "/client")) return role === "CLIENT";
  if (startsWithSegment(pathname, "/dashboard")) return role === "FREELANCER";
  if (startsWithSegment(pathname, "/onboarding")) return false;
  return true;
}

export interface PostAuthSubject {
  role: Role | null;
  onboardingComplete: boolean;
  membership: { hasAccess: boolean };
}

function membershipPath(next: string | null): Route {
  return asRoute(next && next !== "/" ? `/membership?next=${encodeURIComponent(next)}` : "/membership");
}

/**
 * After sign-in/sign-up (§18): onboarding incomplete -> /onboarding; CLIENT
 * or FREELANCER without membership access -> /membership (carrying a valid
 * `next`); otherwise a valid `next` path the role can open; otherwise the
 * role's home (FREELANCER /dashboard, CLIENT /client/dashboard, admins /admin).
 */
export function postAuthRedirect(viewer: PostAuthSubject, next?: string | null): Route {
  if (!viewer.onboardingComplete) return asRoute("/onboarding");
  const safe = safeNextPath(next);
  const usable = safe && isPathForRole(safe, viewer.role) ? safe : null;
  if ((viewer.role === "CLIENT" || viewer.role === "FREELANCER") && !viewer.membership.hasAccess) {
    return membershipPath(usable);
  }
  return usable ? asRoute(usable) : homePathForRole(viewer.role);
}

/** Path of the current page request (without the query string); "/" when unknown. */
export async function getCurrentPathname(): Promise<string> {
  const h = await getRequestHeaders();
  const pathname = h?.get(PATHNAME_HEADER);
  return pathname && pathname.startsWith("/") ? pathname : "/";
}

/** Path plus query string of the current page request, for `?next=` links. */
export async function getCurrentPath(): Promise<string> {
  const h = await getRequestHeaders();
  const pathname = h?.get(PATHNAME_HEADER);
  if (!pathname || !pathname.startsWith("/")) return "/";
  const search = h?.get(SEARCH_HEADER) ?? "";
  return search.startsWith("?") ? `${pathname}${search}` : pathname;
}

/** `/membership?next=<current path>` for the current request (the Payment Shield's redirect, §18). */
export async function membershipPathForCurrentRequest(): Promise<Route> {
  return membershipPath(safeNextPath(await getCurrentPath()));
}

/** `/login?next=<current path>` for the current request. */
export async function loginPathForCurrentRequest(): Promise<Route> {
  const current = safeNextPath(await getCurrentPath());
  return asRoute(current && current !== "/" ? `/login?next=${encodeURIComponent(current)}` : "/login");
}
