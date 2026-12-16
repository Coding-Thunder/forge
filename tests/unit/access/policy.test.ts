import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "@/proxy";
import {
  MEMBERSHIP_EXEMPT_ACTIONS,
  MEMBERSHIP_EXEMPT_API_ROUTES,
  PUBLIC_ACTIONS,
  ROUTE_ACCESS,
  isMarketplacePage,
  isMembershipExemptAction,
  isMembershipExemptPath,
  isPublicAction,
  routeAccessFor,
  type RouteAccess,
} from "@/server/access/policy";
import { actionNameIn, exemptLiterals, exportedMethods, findCalls, membershipOptionsIn, stripComments } from "./source-scan";

/**
 * The route policy must mirror docs/ARCHITECTURE.md §18 and §24, and the code
 * must agree with it: only pages, route handlers and actions the policy marks
 * "exempt" may pass `membership: "exempt"`, and every page or route handler in
 * src/app must be listed.
 */

const ROOT = process.cwd();
const DOC = readFileSync(path.join(ROOT, "docs/ARCHITECTURE.md"), "utf8");

function section(start: string, end: string): string {
  const from = DOC.indexOf(start);
  expect(from, `${start} not found`).toBeGreaterThan(-1);
  const to = DOC.indexOf(end, from);
  return DOC.slice(from, to === -1 ? undefined : to);
}

interface RouteRow {
  routes: string[];
  access: string;
}

const ROUTE_ROWS: RouteRow[] = section("## 24. Routes", "## 25.")
  .split("\n")
  .filter((line) => line.startsWith("| `"))
  .map((line) => {
    const cells = line.split("|").map((cell) => cell.trim());
    return { routes: [...(cells[1] ?? "").matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? ""), access: cells[2] ?? "" };
  });

/** What a §24 access code means in policy terms. */
function expectedFor(access: string): Pick<RouteAccess, "audience" | "membership"> & { allowIncompleteOnboarding?: boolean } {
  switch (access) {
    case "P":
      return { audience: "anyone", membership: "exempt" };
    case "M":
      return { audience: "account", membership: "required" };
    case "A, x":
      return { audience: "account", membership: "exempt", allowIncompleteOnboarding: true };
    case "F, M":
      return { audience: "freelancer", membership: "required" };
    case "F, x":
      return { audience: "freelancer", membership: "exempt" };
    case "C, M":
      return { audience: "client", membership: "required" };
    case "C, x":
      return { audience: "client", membership: "exempt" };
    case "owner/AD, x":
      return { audience: "owner-or-admin", membership: "exempt" };
    case "AD":
    case "AD (edit SA)":
      return { audience: "admin", membership: "required" };
    case "dev only":
      return { audience: "development", membership: "exempt" };
    default:
      throw new Error(`Unknown §24 access code "${access}"`);
  }
}

const pageEntries = ROUTE_ACCESS.filter((entry) => entry.kind === "page");
const byPattern = new Map(ROUTE_ACCESS.map((entry) => [entry.pattern, entry]));

describe("ROUTE_ACCESS", () => {
  it("has one entry per pattern", () => {
    expect(byPattern.size).toBe(ROUTE_ACCESS.length);
  });

  it("mirrors every §24 page route", () => {
    expect(ROUTE_ROWS.length).toBeGreaterThan(30);
    for (const row of ROUTE_ROWS) {
      const expected = expectedFor(row.access);
      for (const route of row.routes) {
        const entry = byPattern.get(route);
        expect(entry, `${route} is missing from ROUTE_ACCESS`).toBeDefined();
        expect(entry, route).toMatchObject({ kind: "page", audience: expected.audience, membership: expected.membership });
        if (expected.allowIncompleteOnboarding) expect(entry?.allowIncompleteOnboarding, route).toBe(true);
      }
    }
  });

  it("lists no page outside §24", () => {
    const documented = new Set(ROUTE_ROWS.flatMap((row) => row.routes));
    expect(pageEntries.map((entry) => entry.pattern).filter((pattern) => !documented.has(pattern))).toEqual([]);
  });

  it("lists every §24 route handler", () => {
    const apiLine = section("## 24. Routes", "## 25.")
      .split("\n")
      .find((line) => line.startsWith("API:"));
    expect(apiLine).toBeDefined();
    const handlers = [
      "/api/auth/[...all]",
      "/api/uploads",
      "/api/files/[...key]",
      "/api/notifications/summary",
      "/api/conversations",
      "/api/conversations/[id]/messages",
      "/api/webhooks/razorpay",
      "/api/cron/maintenance",
      "/api/health",
    ];
    for (const handler of handlers) {
      const documentedAs = handler === "/api/conversations/[id]/messages" ? "/[id]/messages" : handler;
      expect(apiLine, handler).toContain(documentedAs);
      expect(byPattern.get(handler)?.kind, handler).toBe("api");
    }
    expect(ROUTE_ACCESS.filter((entry) => entry.kind === "api").map((entry) => entry.pattern).sort()).toEqual([...handlers].sort());
  });

  it("matches the §18 allowlist", () => {
    const allowlist = section("Allowlist (membership exempt)", "Redirects (`postAuthRedirect`)");
    const pagesLine = allowlist.split("\n").find((line) => line.startsWith("- Pages:")) ?? "";
    const exemptPages = [...pagesLine.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "");
    expect(exemptPages.length).toBeGreaterThan(10);
    for (const page of exemptPages) expect(byPattern.get(page)?.membership, page).toBe("exempt");

    const memberOnly = ["/explore", "/jobs", "/jobs/[slug]", "/freelancers", "/freelancers/[username]", "/dashboard", "/client/dashboard"];
    for (const page of memberOnly) expect(byPattern.get(page)?.membership, page).toBe("required");
    for (const handler of ["/api/conversations", "/api/conversations/[id]/messages"]) {
      expect(byPattern.get(handler)?.membership, handler).toBe("required");
    }
    for (const handler of ["/api/auth/[...all]", "/api/notifications/summary", "/api/uploads", "/api/files/[...key]", "/api/health"]) {
      expect(byPattern.get(handler)?.membership, handler).toBe("exempt");
    }
  });

  it("lists exactly the §18 action groups", () => {
    const allowlist = section("Allowlist (membership exempt)", "Redirects (`postAuthRedirect`)");
    const actionsLine = allowlist.split("\n").find((line) => line.startsWith("- Actions")) ?? "";
    const [exemptPart = "", publicPart = ""] = actionsLine.split("Only `PUBLIC_ACTIONS`");
    const documented = [...exemptPart.matchAll(/`([a-z_]+\.\*)`/g)].map((match) => match[1] ?? "");
    expect(documented.length).toBeGreaterThan(5);
    expect([...documented].sort()).toEqual([...MEMBERSHIP_EXEMPT_ACTIONS].sort());
    const documentedPublic = [...publicPart.matchAll(/`([a-z_]+\.[a-z_*]+)`/g)].map((match) => match[1] ?? "");
    expect([...documentedPublic].sort()).toEqual([...PUBLIC_ACTIONS].sort());
  });

  it("lists exactly the §18 route handlers", () => {
    const allowlist = section("Allowlist (membership exempt)", "Redirects (`postAuthRedirect`)");
    const handlersLine = allowlist.split("\n").find((line) => line.startsWith("- Route handlers:")) ?? "";
    const globs = [...handlersLine.matchAll(/`(\/api\/[^`]+)`/g)].map((match) => match[1] ?? "");
    const toRegex = (glob: string) =>
      new RegExp(`^${glob.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "§").replace(/\*/g, "[^/]+").replace(/§/g, ".+")}$`);
    expect(globs.length).toBeGreaterThan(5);
    for (const pattern of MEMBERSHIP_EXEMPT_API_ROUTES) {
      expect(globs.filter((glob) => toRegex(glob).test(pattern)), `${pattern} is exempt but not in §18`).toHaveLength(1);
    }
    for (const glob of globs) {
      expect(MEMBERSHIP_EXEMPT_API_ROUTES.some((pattern) => toRegex(glob).test(pattern)), `§18 lists ${glob}`).toBe(true);
    }
    for (const entry of ROUTE_ACCESS.filter((candidate) => candidate.kind === "api" && candidate.membership === "required")) {
      expect(globs.some((glob) => toRegex(glob).test(entry.pattern)), entry.pattern).toBe(false);
    }
  });
});

describe("routeAccessFor", () => {
  it.each([
    ["/", "/"],
    ["/jobs/", "/jobs"],
    ["/jobs?q=react#results", "/jobs"],
    ["/jobs/senior-react-developer-2k3f", "/jobs/[slug]"],
    ["/jobs/senior-react-developer-2k3f/apply", "/jobs/[slug]/apply"],
    ["/client/jobs/create", "/client/jobs/create"],
    ["/client/jobs/65f0c0ffee0000000000abcd", "/client/jobs/[id]"],
    ["/client/jobs/65f0c0ffee0000000000abcd/edit", "/client/jobs/[id]/edit"],
    ["/client/contracts/new", "/client/contracts/new"],
    ["/membership/status?tx=abc", "/membership/status"],
    ["/api/files/public/avatars/a.webp", "/api/files/[...key]"],
    ["/api/auth/sign-in/social", "/api/auth/[...all]"],
  ])("maps %s to %s", (pathname, pattern) => {
    expect(routeAccessFor(pathname)?.pattern).toBe(pattern);
  });

  it("returns null for paths FORGE does not serve, which are never exempt", () => {
    for (const pathname of ["/nope", "/jobsite", "/client", "/dashboard/unknown", "/api/files"]) {
      expect(routeAccessFor(pathname), pathname).toBeNull();
      expect(isMembershipExemptPath(pathname), pathname).toBe(false);
    }
  });

  it("answers the membership question for concrete paths", () => {
    expect(isMembershipExemptPath("/dashboard/subscription")).toBe(true);
    expect(isMembershipExemptPath("/invoices/65f0c0ffee0000000000abcd")).toBe(true);
    expect(isMembershipExemptPath("/dashboard/applications/65f0c0ffee0000000000abcd")).toBe(false);
    expect(isMembershipExemptPath("/client/dashboard")).toBe(false);
  });
});

describe("isMembershipExemptAction", () => {
  it("accepts allowlisted groups only", () => {
    expect(isMembershipExemptAction("auth.sign_in")).toBe(true);
    expect(isMembershipExemptAction("membership.create_order")).toBe(true);
    expect(isMembershipExemptAction("profile.update")).toBe(true);
    expect(isMembershipExemptAction("settings.update_notifications")).toBe(true);
    expect(isMembershipExemptAction("proposals.submit")).toBe(false);
    expect(isMembershipExemptAction("authx.sign_in")).toBe(false);
    expect(isMembershipExemptAction("membership")).toBe(false);
    expect(isMembershipExemptAction("membership.")).toBe(false);
    expect(isMembershipExemptAction("jobs.profile.update")).toBe(false);
  });
});

describe("isPublicAction", () => {
  it("accepts only the sign-in family, the contact form, ending a support view and the showcase sign-in", () => {
    expect(PUBLIC_ACTIONS.length).toBeGreaterThan(0);
    expect(isPublicAction("auth.sign_in")).toBe(true);
    expect(isPublicAction("contact.send")).toBe(true);
    expect(isPublicAction("support_view.end")).toBe(true);
    expect(isPublicAction("demo.showcase_sign_in")).toBe(true);
    expect(isPublicAction("support_view.start")).toBe(false);
    expect(isPublicAction("demo.reset")).toBe(false);
    expect(isPublicAction("jobs.search")).toBe(false);
    expect(isPublicAction("membership.create_order")).toBe(false);
  });
});

/* ---------- The code agrees with the policy ---------- */

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

/** src/app/(public)/jobs/[slug]/page.tsx → /jobs/[slug] */
function routeOf(file: string): string {
  const relative = path.relative(path.join(ROOT, "src/app"), path.dirname(file)).split(path.sep);
  const segments = relative.filter((segment) => segment && !/^\(.+\)$/.test(segment));
  return `/${segments.join("/")}`;
}

const APP_FILES = walk(path.join(ROOT, "src/app"));
const PAGES = APP_FILES.filter((file) => /[/\\]page\.tsx$/.test(file));
const HANDLERS = APP_FILES.filter((file) => /[/\\]route\.ts$/.test(file));
const GUARDS = ["requireViewer", "requireRole", "requirePermission", "requireActor", "requireApiViewer"] as const;
const PAGE_GUARDS = ["requireViewer", "requireRole", "requirePermission"] as const;
/** Area layouts that check only the role (§18); every page inside guards itself. */
const ROLE_ONLY_LAYOUTS = new Set(["/dashboard", "/client"]);
/** Modules that define the membership option rather than pass it. */
const DEFINES_MEMBERSHIP_OPTION = new Set(["src/server/access/policy.ts", "src/server/auth/viewer.ts", "src/server/actions/_lib/action.ts"]);
const SRC_FILES = walk(path.join(ROOT, "src")).filter((file) => /\.(ts|tsx)$/.test(file));

function relativeOf(file: string): string {
  return path.relative(ROOT, file).split(path.sep).join("/");
}

/** Why `file` may pass membership "exempt" to a guard, or null when it may not. */
function exemptGuardAllowed(file: string): string | null {
  const route = routeOf(file);
  if (/[/\\]layout\.tsx$/.test(file)) {
    if (ROLE_ONLY_LAYOUTS.has(route)) return "role-only area layout";
    return byPattern.get(route)?.membership === "exempt" ? "layout of an exempt route" : null;
  }
  if (/[/\\](page\.tsx|route\.ts)$/.test(file) && file.startsWith(path.join(ROOT, "src/app"))) {
    return byPattern.get(route)?.membership === "exempt" ? "exempt in ROUTE_ACCESS" : null;
  }
  return null;
}

describe("pages and route handlers", () => {
  it("are all listed in the policy", () => {
    for (const file of [...PAGES, ...HANDLERS]) {
      const route = routeOf(file);
      const kind = file.endsWith("route.ts") ? "api" : "page";
      expect(byPattern.get(route)?.kind, `${path.relative(ROOT, file)} (${route}) is not in ROUTE_ACCESS`).toBe(kind);
    }
  });

  it("call a page guard on every page that needs a signed-in account", () => {
    for (const file of PAGES) {
      const entry = byPattern.get(routeOf(file));
      if (!entry || entry.audience === "anyone" || entry.audience === "development") continue;
      const guards = findCalls(readFileSync(file, "utf8"), PAGE_GUARDS);
      expect(guards.length, `${relativeOf(file)} must call requireViewer, requireRole or requirePermission`).toBeGreaterThan(0);
    }
  });

  it("guard route handlers: mutations with requireActor and assertSameOrigin, member-only reads with a guard", () => {
    for (const file of HANDLERS) {
      const entry = byPattern.get(routeOf(file));
      if (!entry || entry.audience === "system" || entry.pattern === "/api/auth/[...all]") continue;
      const source = readFileSync(file, "utf8");
      const methods = exportedMethods(source);
      const calls = (names: readonly string[]) => findCalls(source, names).length;
      if (methods.some((method) => ["POST", "PUT", "PATCH", "DELETE"].includes(method))) {
        expect(calls(["requireActor"]), `${relativeOf(file)}: mutations need requireActor (read-only in support view)`).toBeGreaterThan(0);
        expect(calls(["assertSameOrigin"]), `${relativeOf(file)}: mutations need assertSameOrigin`).toBeGreaterThan(0);
      }
      if (entry.membership === "required") {
        expect(calls(["requireApiViewer", "requireActor"]), `${relativeOf(file)} is member-only`).toBeGreaterThan(0);
      }
    }
  });
});

describe("the membership option in code", () => {
  it("appears as an \"exempt\" literal only as a guard's or an action's membership option", () => {
    for (const file of SRC_FILES) {
      const relative = relativeOf(file);
      if (DEFINES_MEMBERSHIP_OPTION.has(relative)) continue;
      const source = readFileSync(file, "utf8");
      const literals = exemptLiterals(source);
      if (literals.length === 0) continue;
      for (const literal of literals) {
        expect(literal.asMembershipOption, `${relative}: an "exempt" literal outside a membership option`).toBe(true);
      }
      const inCalls = [...findCalls(source, GUARDS), ...findCalls(source, ["createAction"])]
        .flatMap((call) => membershipOptionsIn(call.args))
        .filter((value) => value === "exempt").length;
      expect(inCalls, `${relative}: membership "exempt" outside a guard call or createAction config`).toBe(literals.length);
    }
  });

  it("is passed to guards only as a literal, and \"exempt\" only where the policy allows it", () => {
    let exempted = 0;
    for (const file of SRC_FILES) {
      const relative = relativeOf(file);
      if (DEFINES_MEMBERSHIP_OPTION.has(relative)) continue;
      for (const call of findCalls(readFileSync(file, "utf8"), GUARDS)) {
        const values = membershipOptionsIn(call.args);
        expect(values, `${relative}: ${call.callee} gets a membership value the policy cannot check`).not.toContain("dynamic");
        if (!values.includes("exempt")) continue;
        exempted += 1;
        expect(exemptGuardAllowed(file), `${relative}: ${call.callee} passes membership "exempt"`).not.toBeNull();
      }
    }
    expect(exempted).toBeGreaterThan(0);
  });

  it("is passed to createAction only as a literal, and \"exempt\" only for allowlisted names", () => {
    let checked = 0;
    for (const file of SRC_FILES) {
      const relative = relativeOf(file);
      if (DEFINES_MEMBERSHIP_OPTION.has(relative)) continue;
      for (const call of findCalls(readFileSync(file, "utf8"), ["createAction"])) {
        const name = actionNameIn(call.args);
        expect(name, `${relative}: createAction needs a literal name`).not.toBeNull();
        const values = membershipOptionsIn(call.args);
        expect(values, `${relative}: ${name} gets a membership value the policy cannot check`).not.toContain("dynamic");
        if (!values.includes("exempt")) continue;
        checked += 1;
        expect(isMembershipExemptAction(name ?? ""), `${relative}: ${name} passes membership "exempt"`).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("is never skipped through createPublicAction except for the public actions", () => {
    let checked = 0;
    for (const file of SRC_FILES) {
      const relative = relativeOf(file);
      if (DEFINES_MEMBERSHIP_OPTION.has(relative)) continue;
      for (const call of findCalls(readFileSync(file, "utf8"), ["createPublicAction"])) {
        checked += 1;
        const name = actionNameIn(call.args);
        expect(name, `${relative}: createPublicAction needs a literal name`).not.toBeNull();
        expect(isPublicAction(name ?? ""), `${relative}: ${name} may not be a public action (PUBLIC_ACTIONS)`).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("keeps the wrappers themselves secure by default", () => {
    const viewer = stripComments(readFileSync(path.join(ROOT, "src/server/auth/viewer.ts"), "utf8"));
    expect(viewer).toMatch(/requirement === "exempt"\) return false/);
    const action = stripComments(readFileSync(path.join(ROOT, "src/server/actions/_lib/action.ts"), "utf8"));
    expect(action).toMatch(/membership: config\.membership/);
  });
});

describe("proxy", () => {
  const request = (pathname: string) => new NextRequest(new URL(pathname, "http://localhost:3000"));
  const sample = (pattern: string) =>
    pattern.replace(/\[\.\.\.[^\]]+\]/g, "a/b").replace(/\[[^\]]+\]/g, "65f0c0ffee0000000000abcd");

  it("sends signed-out visitors of every signed-in page to the login page, and no public page", () => {
    for (const entry of pageEntries) {
      if (entry.audience === "development") continue;
      const redirected = proxy(request(sample(entry.pattern))).status === 307;
      expect(redirected, entry.pattern).toBe(entry.audience !== "anyone");
    }
  });
});

describe("isMarketplacePage", () => {
  it("is true for the members-only marketplace only, so the sign-in page welcomes returning members back", () => {
    for (const path of ["/explore", "/jobs", "/jobs/", "/jobs?page=2", "/jobs/x", "/jobs/x/apply", "/freelancers", "/freelancers/x#reviews"]) {
      expect(isMarketplacePage(path), path).toBe(true);
    }
    for (const path of [
      "/",
      "/dashboard",
      "/dashboard/messages?c=1",
      "/dashboard/applications/x",
      "/client/jobs/x?tab=applicants",
      "/client/jobs/create",
      "/admin",
      "/membership",
      "/pricing",
      "/categories",
      "/no-such-page",
      "/JOBS",
      "/jobsx",
    ]) {
      expect(isMarketplacePage(path), path).toBe(false);
    }
  });
});
