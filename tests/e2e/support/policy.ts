// What: the app's route access policy (src/server/access/policy.ts, the Payment Shield's single source of truth) for E2E specs, plus concrete paths for its patterns.
// Inputs: the policy module, loaded outside Next.js: its `import "server-only"` build marker is answered with an empty module first (what scripts/shims/server-only.ts does for scripts and Vitest); sample values for [param] segments.
// Outputs: memberOnlyPages(role), exemptPages(role), memberOnlyApiRoutes() and concretePath(pattern, params); nothing is copied, so a policy change changes what the specs visit.
import Module, { createRequire } from "node:module";
import path from "node:path";
import type { RouteAccess, RouteAudience } from "@/server/access/policy";
import { findProjectRoot } from "./project";

export type { RouteAccess };
export type MemberRole = "FREELANCER" | "CLIENT";

interface PolicyModule {
  ROUTE_ACCESS: readonly RouteAccess[];
  routeAccessFor: (pathname: string) => RouteAccess | null;
  isMembershipExemptPath: (pathname: string) => boolean;
}

let loaded: PolicyModule | null = null;

/** The real policy module (loaded once per worker). */
export function policy(): PolicyModule {
  if (loaded) return loaded;
  const root = findProjectRoot(__dirname);
  const load = createRequire(path.join(root, "package.json"));
  // `server-only` throws outside a React Server environment; the policy is plain data, so answer the marker with an empty module.
  const marker = load.resolve("server-only");
  if (!load.cache[marker]) {
    const shim = new Module(marker);
    shim.filename = marker;
    shim.loaded = true;
    shim.exports = {};
    load.cache[marker] = shim;
  }
  loaded = load(path.join(root, "src", "server", "access", "policy.ts")) as PolicyModule;
  return loaded;
}

function audiencesFor(role: MemberRole): RouteAudience[] {
  return ["account", role === "FREELANCER" ? "freelancer" : "client"];
}

/** Pages a CLIENT or FREELANCER can open that require a membership (the Payment Shield's protected pages for that role). */
export function memberOnlyPages(role: MemberRole): RouteAccess[] {
  const audiences = audiencesFor(role);
  return policy().ROUTE_ACCESS.filter((entry) => entry.kind === "page" && entry.membership === "required" && audiences.includes(entry.audience));
}

/** Membership-exempt pages of a signed-in CLIENT or FREELANCER (§18 allowlist), including /invoices/[id]. */
export function exemptPages(role: MemberRole): RouteAccess[] {
  const audiences: RouteAudience[] = [...audiencesFor(role), "owner-or-admin"];
  return policy().ROUTE_ACCESS.filter((entry) => entry.kind === "page" && entry.membership === "exempt" && audiences.includes(entry.audience));
}

/** Route handlers a signed-in account reaches that require a membership. */
export function memberOnlyApiRoutes(): RouteAccess[] {
  return policy().ROUTE_ACCESS.filter((entry) => entry.kind === "api" && entry.membership === "required" && entry.audience === "account");
}

/** Fills `[param]` and `[...param]` segments ("/jobs/[slug]" → "/jobs/<slug>"); throws when a value is missing. */
export function concretePath(pattern: string, params: Record<string, string>): string {
  return pattern.replace(/\[(?:\.\.\.)?([A-Za-z]+)\]/g, (_match, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`No sample value for [${name}] in ${pattern}.`);
    return value;
  });
}
