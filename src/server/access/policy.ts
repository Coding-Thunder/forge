import "server-only";

/**
 * Route access policy (docs/ARCHITECTURE.md §18 and §24): who may open each
 * page and route handler, and where the Payment Shield applies. It is the one
 * list of membership exemptions: only the pages, route handlers and actions
 * marked "exempt" here may pass `membership: "exempt"` to a guard or to
 * `createAction` (tests/unit/access/policy.test.ts checks the code against
 * it, and checks this table against §24).
 *
 * Guards still do the enforcing: every page calls `requireViewer` /
 * `requireRole` / `requirePermission`, route handlers `requireApiViewer` /
 * `requireActor`. The nav uses this table to show a lock on member-only links
 * for viewers without access; the E2E crawler uses it to know what each
 * account should be able to open.
 */

export type RouteAudience =
  /** §24 "P": anyone, signed in or not. */
  | "anyone"
  /** §24 "A" (and marketplace pages without a role letter): any signed-in account. */
  | "account"
  | "freelancer"
  | "client"
  /** ADMIN or SUPER_ADMIN. */
  | "admin"
  /** The record's owner or an admin; the service checks ownership. */
  | "owner-or-admin"
  /** Development only: 404 in production. */
  | "development"
  /** No session: verified by a signature or a secret. */
  | "system";

export type MembershipRule = "required" | "exempt";

export interface RouteAccess {
  /** §24 path pattern: `[param]` matches one segment, `[...param]` one or more. */
  pattern: string;
  kind: "page" | "api";
  audience: RouteAudience;
  /**
   * Payment Shield for CLIENT and FREELANCER accounts. "required" is the
   * guard default (staff and demo accounts always pass); "exempt" means no
   * membership is needed (public and system routes, and the §18 allowlist).
   */
  membership: MembershipRule;
  /** Signed-in accounts that have not finished onboarding may use it. */
  allowIncompleteOnboarding: boolean;
  /** A rule the table alone does not express. */
  note?: string;
}

type Options = Pick<RouteAccess, "note"> & { allowIncompleteOnboarding?: boolean };

function entry(kind: RouteAccess["kind"], pattern: string, audience: RouteAudience, membership: MembershipRule, options: Options = {}): RouteAccess {
  const { allowIncompleteOnboarding = false, note } = options;
  return note ? { pattern, kind, audience, membership, allowIncompleteOnboarding, note } : { pattern, kind, audience, membership, allowIncompleteOnboarding };
}

const page = (pattern: string, audience: RouteAudience, membership: MembershipRule, options?: Options) =>
  entry("page", pattern, audience, membership, options);
const api = (pattern: string, audience: RouteAudience, membership: MembershipRule, options?: Options) =>
  entry("api", pattern, audience, membership, options);

const SIGNED_IN_EXEMPT = { allowIncompleteOnboarding: true } as const;

/** Every page and route handler of §24, plus the development-only pages. */
export const ROUTE_ACCESS: readonly RouteAccess[] = [
  // Public pages (§24 "P").
  page("/", "anyone", "exempt"),
  page("/categories", "anyone", "exempt"),
  page("/refund-policy", "anyone", "exempt"),
  page("/shipping-policy", "anyone", "exempt"),
  page("/pricing", "anyone", "exempt"),
  page("/about", "anyone", "exempt"),
  page("/contact", "anyone", "exempt"),
  page("/terms", "anyone", "exempt"),
  page("/privacy", "anyone", "exempt"),
  page("/certificates/verified/[certificateId]", "anyone", "exempt", {
    note: "Public certificate verification from the certificate registry (docs/CERTIFICATES.md).",
  }),
  page("/login", "anyone", "exempt"),
  page("/register", "anyone", "exempt"),
  page("/forgot-password", "anyone", "exempt"),
  page("/reset-password", "anyone", "exempt"),
  page("/verify-email", "anyone", "exempt"),
  page("/unauthorized", "anyone", "exempt"),

  // The member marketplace (§24 "M"): signed-out visitors go to /login?next=.
  page("/explore", "account", "required"),
  page("/jobs", "account", "required"),
  page("/jobs/[slug]", "account", "required"),
  page("/jobs/[slug]/apply", "freelancer", "required"),
  page("/freelancers", "account", "required"),
  page("/freelancers/[username]", "account", "required"),

  // Setup and membership (§24 "A, x").
  page("/onboarding", "account", "exempt", SIGNED_IN_EXEMPT),
  page("/membership", "account", "exempt", SIGNED_IN_EXEMPT),
  page("/membership/status", "account", "exempt", SIGNED_IN_EXEMPT),

  // Freelancer area.
  page("/dashboard", "freelancer", "required"),
  page("/dashboard/profile", "freelancer", "exempt"),
  page("/dashboard/portfolio", "freelancer", "exempt"),
  page("/dashboard/settings", "freelancer", "exempt"),
  page("/dashboard/jobs", "freelancer", "required"),
  page("/dashboard/saved-jobs", "freelancer", "required"),
  page("/dashboard/applications", "freelancer", "required"),
  page("/dashboard/applications/[id]", "freelancer", "required"),
  page("/dashboard/invitations", "freelancer", "required"),
  page("/dashboard/projects", "freelancer", "required"),
  page("/dashboard/projects/[id]", "freelancer", "required"),
  page("/dashboard/earnings", "freelancer", "required"),
  page("/dashboard/messages", "freelancer", "required"),
  page("/dashboard/notifications", "freelancer", "exempt"),
  page("/dashboard/subscription", "freelancer", "exempt"),

  // Client area.
  page("/client/dashboard", "client", "required"),
  page("/client/jobs", "client", "required"),
  page("/client/jobs/create", "client", "required"),
  page("/client/jobs/[id]", "client", "required"),
  page("/client/jobs/[id]/edit", "client", "required"),
  page("/client/applications", "client", "required"),
  page("/client/contracts", "client", "required"),
  page("/client/contracts/new", "client", "required"),
  page("/client/contracts/[id]", "client", "required"),
  page("/client/messages", "client", "required"),
  page("/client/notifications", "client", "exempt"),
  page("/client/payments", "client", "exempt", { note: "Milestone payment sections are for members only." }),
  page("/client/settings", "client", "exempt"),

  page("/invoices/[id]", "owner-or-admin", "exempt"),

  // Admin console (staff always have access, so the default applies).
  page("/admin", "admin", "required"),
  page("/admin/users", "admin", "required"),
  page("/admin/users/[id]", "admin", "required"),
  page("/admin/jobs", "admin", "required"),
  page("/admin/applications", "admin", "required"),
  page("/admin/contracts", "admin", "required"),
  page("/admin/payments", "admin", "required"),
  page("/admin/subscriptions", "admin", "required"),
  page("/admin/categories", "admin", "required"),
  page("/admin/disputes", "admin", "required"),
  page("/admin/disputes/[id]", "admin", "required"),
  page("/admin/reports", "admin", "required"),
  page("/admin/analytics", "admin", "required"),
  page("/admin/announcements", "admin", "required"),
  page("/admin/audit-logs", "admin", "required"),
  page("/admin/settings", "admin", "required", { note: "Editing needs SUPER_ADMIN." }),
  page("/admin/demo-data", "admin", "required"),

  // Development only (404 in production).
  page("/dev/outbox", "development", "exempt"),
  page("/dev/outbox/[id]", "development", "exempt"),
  page("/dev/ui", "development", "exempt"),
  page("/dev/ui/shell/[area]", "development", "exempt"),

  // Route handlers.
  api("/api/auth/[...all]", "anyone", "exempt", SIGNED_IN_EXEMPT),
  api("/api/uploads", "account", "exempt", {
    allowIncompleteOnboarding: true,
    note: "Only AVATAR, COMPANY_LOGO and PORTFOLIO_IMAGE uploads are exempt; other purposes require membership.",
  }),
  api("/api/files/[...key]", "anyone", "exempt", {
    allowIncompleteOnboarding: true,
    note: "Public files for anyone. Private files: owners and admins always; anyone else needs membership and the context rule.",
  }),
  api("/api/notifications/summary", "account", "exempt", SIGNED_IN_EXEMPT),
  api("/api/conversations", "account", "required"),
  api("/api/conversations/[id]/messages", "account", "required"),
  api("/api/webhooks/razorpay", "system", "exempt", { note: "Razorpay webhook signature." }),
  api("/api/cron/maintenance", "system", "exempt", { note: "CRON_SECRET bearer token." }),
  api("/api/health", "anyone", "exempt"),
];

/**
 * Server actions that pass `membership: "exempt"` (§18), as `createAction`
 * names: "group.*" covers every action of a group. Every other action
 * requires membership. Names feature agents use:
 * - "auth.<verb>" (A2), "notifications.<verb>" (A2), "contact.<verb>" (public form);
 * - "onboarding.<verb>" for the setup wizard (F3);
 * - "profile.<verb>", "portfolio.<verb>", "account.<verb>" and
 *   "settings.<verb>" for profile, portfolio, account and settings pages (F3);
 * - "membership.<verb>" for checkout, verification, failure reporting,
 *   cancel and resume (F7), e.g. "membership.create_order",
 *   "membership.verify_payment", "membership.report_failure",
 *   "membership.cancel", "membership.resume".
 */
export const MEMBERSHIP_EXEMPT_ACTIONS: readonly string[] = [
  "auth.*",
  "notifications.*",
  "onboarding.*",
  "profile.*",
  "portfolio.*",
  "account.*",
  "settings.*",
  "membership.*",
  "contact.*",
];

/**
 * Actions anyone may call without signing in (`createPublicAction`): they
 * skip every guard, including the Payment Shield, so only these names may
 * use it. Everything a signed-in member does goes through `createAction`.
 * F10's showcase sign-in is "demo.showcase_sign_in".
 */
export const PUBLIC_ACTIONS: readonly string[] = ["auth.*", "contact.*", "support_view.end", "demo.showcase_sign_in"];

/**
 * Route handlers that need no membership (§18 "Route handlers"), as
 * ROUTE_ACCESS patterns. Uploads and file reads are exempt at the route and
 * apply the Payment Shield per purpose and per file (src/server/storage).
 */
export const MEMBERSHIP_EXEMPT_API_ROUTES: readonly string[] = ROUTE_ACCESS.filter(
  (entry) => entry.kind === "api" && entry.membership === "exempt",
).map((entry) => entry.pattern);

interface CompiledRoute {
  access: RouteAccess;
  regex: RegExp;
  staticSegments: number;
  catchAll: boolean;
}

function segmentSource(segment: string): string {
  if (/^\[\.\.\.[^\]]+\]$/.test(segment)) return "[^/]+(?:/[^/]+)*";
  if (/^\[[^\]]+\]$/.test(segment)) return "[^/]+";
  return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compile(access: RouteAccess): CompiledRoute {
  const segments = access.pattern.split("/").filter(Boolean);
  const source = segments.map(segmentSource).join("/");
  return {
    access,
    regex: new RegExp(`^/${source}$`),
    staticSegments: segments.filter((segment) => !segment.startsWith("[")).length,
    catchAll: segments.some((segment) => segment.startsWith("[...")),
  };
}

const COMPILED: readonly CompiledRoute[] = ROUTE_ACCESS.map(compile);

/** "/jobs/?page=2#top" → "/jobs" (no query, no hash, no trailing slash). */
export function normalizePathname(pathname: string): string {
  const path = (pathname.split(/[?#]/)[0] ?? "").replace(/\/+$/, "");
  return path.startsWith("/") ? path : `/${path}`;
}

/**
 * The policy entry for a concrete path (query strings and hashes are
 * ignored), or null for paths FORGE does not serve. Static segments win over
 * dynamic ones (`/client/jobs/create` over `/client/jobs/[id]`).
 */
export function routeAccessFor(pathname: string): RouteAccess | null {
  const path = normalizePathname(pathname);
  let best: CompiledRoute | null = null;
  for (const route of COMPILED) {
    if (!route.regex.test(path)) continue;
    if (
      !best ||
      route.staticSegments > best.staticSegments ||
      (route.staticSegments === best.staticSegments && best.catchAll && !route.catchAll)
    ) {
      best = route;
    }
  }
  return best?.access ?? null;
}

/** The member marketplace (§24 "M"): /explore, /jobs, /freelancers and the pages under them. */
const MARKETPLACE_PATH = /^\/(?:explore|jobs|freelancers)(?:\/|$)/;

/**
 * Whether `pathname` is a members-only marketplace page, the pages signed-out
 * visitors reach from the public site (the sign-in page explains them).
 * Member-area pages, staff pages and paths FORGE does not serve are not.
 */
export function isMarketplacePage(pathname: string): boolean {
  const access = routeAccessFor(pathname);
  return access?.kind === "page" && access.membership === "required" && MARKETPLACE_PATH.test(normalizePathname(pathname));
}

/** Whether a signed-in CLIENT or FREELANCER without membership may use `pathname`. Unknown paths are not exempt. */
export function isMembershipExemptPath(pathname: string): boolean {
  return routeAccessFor(pathname)?.membership === "exempt";
}

function matchesActionRule(rule: string, name: string): boolean {
  return rule.endsWith(".*") ? name.startsWith(rule.slice(0, -1)) && name.length > rule.length - 1 : name === rule;
}

/** Whether a `createAction` name is on the §18 allowlist (see MEMBERSHIP_EXEMPT_ACTIONS). */
export function isMembershipExemptAction(name: string): boolean {
  return MEMBERSHIP_EXEMPT_ACTIONS.some((rule) => matchesActionRule(rule, name));
}

/** Whether an action name may use `createPublicAction` (see PUBLIC_ACTIONS). */
export function isPublicAction(name: string): boolean {
  return PUBLIC_ACTIONS.some((rule) => matchesActionRule(rule, name));
}
