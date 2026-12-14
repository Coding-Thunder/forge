import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy } from "@/server/security/csp";

/**
 * Request proxy (docs/ARCHITECTURE.md §12, §28). Three jobs, no database access:
 *
 * - Pass the requested path to server components (`x-forge-pathname`,
 *   `x-forge-search`) so guards can send signed-out visitors to
 *   `/login?next=<path>`. Client-supplied values of these headers are
 *   overwritten.
 * - Optimistic redirect: a page request to a protected area without a session
 *   cookie goes straight to the login page. This only saves a render; every
 *   protected page still checks the session and the membership itself
 *   (`requireViewer`, `requireRole`), and server actions check with
 *   `requireActor`. The proxy never reads the database, so it cannot apply
 *   the Payment Shield (§18).
 * - Content-Security-Policy on every page response in a production build
 *   (src/server/security/csp.ts): computed from the runtime environment, so
 *   it allows the Razorpay endpoints and storage origin this server uses.
 *
 * API routes and static files are excluded from the matcher: API routes
 * authenticate themselves (and the proxy would otherwise buffer, and truncate,
 * large upload bodies); static files need no page policy.
 */

const PATHNAME_HEADER = "x-forge-pathname";
const SEARCH_HEADER = "x-forge-search";
/** Better Auth's session cookie with FORGE's prefix, plain and `__Secure-` (https). */
const SESSION_COOKIES = ["forge.session_token", "__Secure-forge.session_token"] as const;
/** Areas that need a signed-in account (§24): the app areas, the member marketplace and membership pages. */
const PROTECTED_PREFIXES = [
  "/dashboard",
  "/client",
  "/admin",
  "/onboarding",
  "/membership",
  "/invoices",
  "/explore",
  "/jobs",
  "/freelancers",
] as const;

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function hasSessionCookie(request: NextRequest): boolean {
  return SESSION_COOKIES.some((name) => Boolean(request.cookies.get(name)?.value));
}

function withSecurityPolicy(response: NextResponse): NextResponse {
  const policy = contentSecurityPolicy();
  if (policy) response.headers.set("Content-Security-Policy", policy);
  return response;
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const isPageRequest = request.method === "GET" || request.method === "HEAD";

  if (isPageRequest && isProtectedPath(pathname) && !hasSessionCookie(request)) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    login.searchParams.set("next", `${pathname}${search}`);
    return withSecurityPolicy(NextResponse.redirect(login));
  }

  const headers = new Headers(request.headers);
  headers.set(PATHNAME_HEADER, pathname);
  headers.set(SEARCH_HEADER, search);
  return withSecurityPolicy(NextResponse.next({ request: { headers } }));
}

export const config = {
  matcher: [
    "/((?!api/|_next/static|_next/image|favicon\\.ico|icon\\.svg|robots\\.txt|sitemap\\.xml|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|txt|xml|webmanifest|css|js|map|woff2?)$).*)",
  ],
};
