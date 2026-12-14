import "server-only";
import { env } from "@/lib/env";
import { ForbiddenError } from "@/server/errors";

/**
 * CSRF protection for mutating route handlers (server actions already get
 * Next.js's built-in Origin check).
 *
 * A POST/PUT/PATCH/DELETE is accepted only when its `Origin` (or, when a
 * browser omits it, its `Referer`) is the app's own origin: APP_URL's origin
 * or the origin of the Host the request was addressed to (the same rule
 * Next.js applies to server actions). Requests that carry neither header are
 * rejected: every browser sends one on cross-site and same-site POSTs.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function originOf(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

function requestHost(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwarded || request.headers.get("host")?.trim();
  return host ? host.toLowerCase() : null;
}

function isTrustedOrigin(origin: string, request: Request): boolean {
  const appOrigin = originOf(env().APP_URL);
  if (appOrigin && origin === appOrigin) return true;
  const host = requestHost(request);
  return host !== null && new URL(origin).host.toLowerCase() === host;
}

export function assertSameOrigin(request: Request): void {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return;

  const originHeader = request.headers.get("origin");
  if (originHeader && originHeader !== "null") {
    const origin = originOf(originHeader);
    if (origin && isTrustedOrigin(origin, request)) return;
    throw new ForbiddenError("This request came from another site and was blocked.");
  }

  const referer = request.headers.get("referer");
  if (referer) {
    const origin = originOf(referer);
    if (origin && isTrustedOrigin(origin, request)) return;
    throw new ForbiddenError("This request came from another site and was blocked.");
  }

  throw new ForbiddenError("This request was blocked because its origin could not be verified.");
}
