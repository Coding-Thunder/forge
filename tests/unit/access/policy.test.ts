import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "@/proxy";
import {
  ROUTE_ACCESS,
  isMembershipExemptAction,
  isMembershipExemptPath,
  routeAccessFor,
  type RouteAccess,
} from "@/server/access/policy";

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
/** Development pages that §24 does not list (the style guide and an outbox detail page). */
const UNLISTED_DEV_PAGES = new Set(["/dev/outbox/[id]", "/dev/ui", "/dev/ui/shell/[area]"]);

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

  it("lists no page outside §24 except the development pages", () => {
    const documented = new Set(ROUTE_ROWS.flatMap((row) => row.routes));
    const extra = pageEntries.map((entry) => entry.pattern).filter((pattern) => !documented.has(pattern));
    expect(extra.sort()).toEqual([...UNLISTED_DEV_PAGES].sort());
    for (const pattern of UNLISTED_DEV_PAGES) expect(byPattern.get(pattern)?.audience).toBe("development");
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
    expect(isMembershipExemptAction("proposals.submit")).toBe(false);
    expect(isMembershipExemptAction("authx.sign_in")).toBe(false);
    expect(isMembershipExemptAction("membership")).toBe(false);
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
const EXEMPT_PATTERN = /membership:\s*"exempt"/;
/** Layouts that check only the role (§18) or serve exempt pages only. */
const EXEMPT_LAYOUTS = new Set(["/dashboard", "/client", "/onboarding"]);

describe("pages and route handlers", () => {
  it("are all listed in the policy", () => {
    for (const file of [...PAGES, ...HANDLERS]) {
      const route = routeOf(file);
      const kind = file.endsWith("route.ts") ? "api" : "page";
      expect(byPattern.get(route)?.kind, `${path.relative(ROOT, file)} (${route}) is not in ROUTE_ACCESS`).toBe(kind);
    }
  });

  it("pass membership \"exempt\" only where the policy allows it", () => {
    for (const file of [...PAGES, ...HANDLERS]) {
      if (!EXEMPT_PATTERN.test(readFileSync(file, "utf8"))) continue;
      const route = routeOf(file);
      expect(byPattern.get(route)?.membership, `${path.relative(ROOT, file)} passes membership "exempt"`).toBe("exempt");
    }
    for (const file of APP_FILES.filter((candidate) => /[/\\]layout\.tsx$/.test(candidate))) {
      if (!EXEMPT_PATTERN.test(readFileSync(file, "utf8"))) continue;
      expect(EXEMPT_LAYOUTS.has(routeOf(file)), `${path.relative(ROOT, file)} passes membership "exempt"`).toBe(true);
    }
  });
});

describe("server actions", () => {
  it("pass membership \"exempt\" only when their name is allowlisted", () => {
    const files = walk(path.join(ROOT, "src/server/actions")).filter((file) => file.endsWith(".ts"));
    let checked = 0;
    for (const file of files) {
      const chunks = readFileSync(file, "utf8").split(/\bcreate(?:Public)?Action\(\{/).slice(1);
      for (const chunk of chunks) {
        const name = /name:\s*"([^"]+)"/.exec(chunk)?.[1];
        if (!name || !EXEMPT_PATTERN.test(chunk)) continue;
        checked += 1;
        expect(isMembershipExemptAction(name), `${path.relative(ROOT, file)}: ${name} passes membership "exempt"`).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(0);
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
