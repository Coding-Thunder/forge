import "server-only";
import { env, razorpayEndpointsFor, type ServerEnv } from "@/lib/env";

/**
 * Content-Security-Policy for pages (docs/ARCHITECTURE.md §28), set by the
 * request proxy (src/proxy.ts) so it follows the server's runtime
 * configuration (the Razorpay endpoints, the storage public URL) rather than
 * the build machine's.
 *
 * Production builds only: a real deployment, and a local production build
 * (FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION, the Playwright suite), which then
 * allows the local Razorpay simulator it is configured with. `next dev` gets
 * no policy: Fast Refresh needs eval and its own websocket.
 *
 * What it allows:
 * - scripts, styles, fonts and requests from the app itself; inline scripts
 *   and styles, which Next.js uses to hydrate pages and the UI uses for
 *   positioning (no nonces: they would force every page to render
 *   dynamically);
 * - Razorpay Checkout: its script, its frames, its API and event endpoints
 *   and its images (`https://*.razorpay.com`), plus the configured checkout
 *   and API origins (`razorpayEndpointsFor`);
 * - images from the storage public URL origin (S3_PUBLIC_URL), `data:` and
 *   `blob:` URLs;
 * - nothing else: no plugins, no `<base>` changes, forms post only to the app,
 *   and no other site may frame a page.
 */

/** Razorpay Checkout frames (the payment window). */
const RAZORPAY_FRAME_ORIGINS = ["https://api.razorpay.com", "https://checkout.razorpay.com"] as const;
/** Razorpay Checkout requests (its API and its event endpoint). */
const RAZORPAY_CONNECT_ORIGINS = ["https://api.razorpay.com", "https://lumberjack.razorpay.com"] as const;
/** Razorpay Checkout images (bank and wallet logos). */
const RAZORPAY_IMAGE_SOURCE = "https://*.razorpay.com";

function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const { origin } = new URL(url);
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

/** Space-separated sources without duplicates or empty entries. */
function sources(...values: ReadonlyArray<string | null>): string {
  return [...new Set(values.filter((value): value is string => Boolean(value)))].join(" ");
}

/** The policy for a parsed environment (pure; see `contentSecurityPolicy()`). */
export function buildContentSecurityPolicy(e: ServerEnv): string {
  const endpoints = razorpayEndpointsFor(e);
  const checkout = originOf(endpoints.checkoutUrl);
  const api = originOf(endpoints.apiBaseUrl);
  const storage = originOf(e.S3_PUBLIC_URL);

  const directives: ReadonlyArray<readonly [string, string]> = [
    ["default-src", "'self'"],
    ["script-src", sources("'self'", "'unsafe-inline'", checkout)],
    ["style-src", "'self' 'unsafe-inline'"],
    ["img-src", sources("'self'", "data:", "blob:", storage, RAZORPAY_IMAGE_SOURCE)],
    ["font-src", "'self' data:"],
    ["connect-src", sources("'self'", ...RAZORPAY_CONNECT_ORIGINS, api, checkout)],
    ["frame-src", sources(...RAZORPAY_FRAME_ORIGINS, checkout)],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
  ];
  return directives.map(([name, value]) => `${name} ${value}`).join("; ");
}

let cachedFor: ServerEnv | null = null;
let cachedPolicy: string | null = null;

/**
 * The page policy for this process, or null when pages carry none
 * (development and tests). Computed once per parsed environment.
 */
export function contentSecurityPolicy(): string | null {
  const current = env();
  if (current.NODE_ENV !== "production") return null;
  if (cachedFor !== current) {
    cachedPolicy = buildContentSecurityPolicy(current);
    cachedFor = current;
  }
  return cachedPolicy;
}
