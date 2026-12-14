import { NextResponse, type NextRequest } from "next/server";

/**
 * Request proxy (docs/ARCHITECTURE.md §12). Two jobs, no database access:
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
 *
 * API routes are excluded from the matcher: they authenticate themselves, and
 * the proxy would otherwise buffer (and truncate) large upload bodies.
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

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const isPageRequest = request.method === "GET" || request.method === "HEAD";

  if (isPageRequest && isProtectedPath(pathname) && !hasSessionCookie(request)) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    login.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(login);
  }

  const headers = new Headers(request.headers);
  headers.set(PATHNAME_HEADER, pathname);
  headers.set(SEARCH_HEADER, search);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/((?!api/|_next/static|_next/image|favicon\\.ico|icon\\.svg|robots\\.txt|sitemap\\.xml|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|txt|xml|webmanifest|css|js|map|woff2?)$).*)",
  ],
};
