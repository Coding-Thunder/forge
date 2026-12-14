import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMIN_NAV,
  AREA_NAV,
  CLIENT_NAV,
  FREELANCER_NAV,
  PATHS,
  PUBLIC_NAV,
  dashboardHrefFor,
  dashboardLabelFor,
  isNavItemActive,
  membershipHref,
  navItemsOf,
  navPathsOf,
  resolveNavLinks,
  toRoute,
  type AppArea,
  type AreaNavConfig,
  type DashboardSubject,
} from "@/components/layout/nav";
import { lockedNavPaths } from "@/components/layout/nav-locks";
import type { MembershipStatus, Role } from "@/lib/domain/enums";
import { postAuthRedirect } from "@/server/auth/redirects";

/**
 * The nav configs must match docs/ARCHITECTURE.md §24 exactly: every link is a
 * §24 route of its area, and every §24 route of an area is reachable from (or
 * highlighted by) that area's nav. The table is parsed from the document so
 * the test follows the contract, not a copy of it.
 */

interface RouteRow {
  routes: string[];
  access: string;
}

function readRouteTable(): RouteRow[] {
  const doc = readFileSync(path.join(process.cwd(), "docs/ARCHITECTURE.md"), "utf8");
  const start = doc.indexOf("## 24. Routes");
  const end = doc.indexOf("## 25.", start);
  expect(start, "§24 heading not found").toBeGreaterThan(-1);
  const section = doc.slice(start, end === -1 ? undefined : end);
  return section
    .split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) => {
      const cells = line.split("|").map((cell) => cell.trim());
      const routes = [...(cells[1] ?? "").matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "");
      return { routes, access: cells[2] ?? "" };
    });
}

const table = readRouteTable();
const allRoutes = new Set(table.flatMap((row) => row.routes));
const publicRoutes = new Set(table.filter((row) => row.access === "P").flatMap((row) => row.routes));
/** Routes that need membership (§24 access contains "M"). */
const memberRoutes = new Set(table.filter((row) => /\bM\b/.test(row.access)).flatMap((row) => row.routes));

const AREA_PREFIX: Record<AppArea, RegExp> = {
  freelancer: /^\/dashboard(\/|$)/,
  client: /^\/client(\/|$)/,
  admin: /^\/admin(\/|$)/,
};

/** §24 routes rendered inside an area's shell (by path prefix). */
function areaRoutes(area: AppArea): Set<string> {
  return new Set([...allRoutes].filter((route) => AREA_PREFIX[area].test(route)));
}

/** Routes an area's nav links to or highlights. */
function routesCoveredBy(config: AreaNavConfig): Set<string> {
  const covered = new Set<string>();
  for (const item of navItemsOf(config)) {
    covered.add(String(item.href));
    for (const route of item.routes ?? []) covered.add(route);
  }
  if (config.primaryAction) covered.add(String(config.primaryAction.href));
  return covered;
}

function stripSuffix(href: string): string {
  return href.split(/[?#]/)[0] ?? href;
}

function flattenPaths(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(flattenPaths);
  return [];
}

describe("§24 route table", () => {
  it("is parsed from the architecture document", () => {
    expect(table.length).toBeGreaterThan(30);
    expect(allRoutes.has("/dashboard")).toBe(true);
    expect(allRoutes.has("/client/jobs/[id]/edit")).toBe(true);
    expect(allRoutes.has("/admin/demo-data")).toBe(true);
    expect(publicRoutes.has("/pricing")).toBe(true);
    expect(memberRoutes.has("/jobs")).toBe(true);
    expect(memberRoutes.has("/dashboard/jobs")).toBe(true);
    expect(memberRoutes.has("/dashboard/subscription")).toBe(false);
  });
});

describe.each([
  ["freelancer", FREELANCER_NAV],
  ["client", CLIENT_NAV],
  ["admin", ADMIN_NAV],
] as const)("%s nav", (area, config) => {
  const expected = areaRoutes(area);

  it("is registered under its area", () => {
    expect(AREA_NAV[area]).toBe(config);
    expect(config.area).toBe(area);
  });

  it("links only to §24 routes of the area", () => {
    for (const item of navItemsOf(config)) {
      expect(expected, `${item.title} -> ${String(item.href)}`).toContain(String(item.href));
      expect(String(item.href), `${item.title} links to a dynamic route`).not.toMatch(/\[/);
      for (const route of item.routes ?? []) {
        expect(expected, `${item.title} highlights ${route}`).toContain(route);
      }
    }
    if (config.primaryAction) expect(expected).toContain(String(config.primaryAction.href));
    expect(expected).toContain(String(config.home));
  });

  it("covers every §24 route of the area", () => {
    const covered = routesCoveredBy(config);
    const missing = [...expected].filter((route) => !covered.has(route));
    expect(missing).toEqual([]);
  });

  it("has no duplicate links and every item has a title and icon", () => {
    const hrefs = navItemsOf(config).map((item) => String(item.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const item of navItemsOf(config)) {
      expect(item.title.trim().length).toBeGreaterThan(0);
      expect(item.icon).toBeTruthy();
    }
  });

  it("points search, messages, notifications and account links at §24 routes", () => {
    expect(allRoutes).toContain(stripSuffix(String(config.search.action)));
    if (config.messagesHref) expect(expected).toContain(String(config.messagesHref));
    if (config.notificationsHref) expect(expected).toContain(String(config.notificationsHref));
    for (const link of config.accountLinks) expect(allRoutes).toContain(String(link.href));
  });
});

describe("search targets", () => {
  it("send freelancers to jobs, clients to freelancers, admins to users", () => {
    expect(String(FREELANCER_NAV.search.action)).toBe("/jobs");
    expect(String(CLIENT_NAV.search.action)).toBe("/freelancers");
    expect(String(ADMIN_NAV.search.action)).toBe("/admin/users");
  });

  it("hide the notification bell and messages shortcut in the admin console", () => {
    expect(ADMIN_NAV.notificationsHref).toBeNull();
    expect(ADMIN_NAV.messagesHref).toBeNull();
  });
});

describe("public nav", () => {
  const links = [...PUBLIC_NAV.header, ...PUBLIC_NAV.footer.flatMap((group) => [...group.links])];

  it("links only to public or member marketplace §24 routes", () => {
    for (const link of links) {
      const href = String(link.href);
      expect(publicRoutes.has(href) || memberRoutes.has(href), `${link.title} -> ${href}`).toBe(true);
    }
    expect(publicRoutes).toContain(String(PUBLIC_NAV.login));
    expect(publicRoutes).toContain(String(PUBLIC_NAV.register));
  });

  it("locks exactly the member-only links for visitors and non-members, and none for members", () => {
    const hrefs = links.map((link) => String(link.href));
    const memberOnly = [...new Set(hrefs.filter((href) => memberRoutes.has(href)))];
    expect(memberOnly.sort()).toEqual(["/explore", "/freelancers", "/jobs"]);
    expect(lockedNavPaths(null, hrefs).sort()).toEqual(memberOnly);
    expect(lockedNavPaths({ membership: { hasAccess: false } }, hrefs).sort()).toEqual(memberOnly);
    expect(lockedNavPaths({ membership: { hasAccess: true } }, hrefs)).toEqual([]);
  });

  it("sends signed-in non-members to /membership and visitors to the page itself", () => {
    const locked = ["/jobs"];
    const [jobs, pricing] = resolveNavLinks(
      [
        { title: "Find work", href: toRoute("/jobs") },
        { title: "Pricing", href: toRoute("/pricing") },
      ],
      locked,
      true,
    );
    expect(jobs).toEqual({ title: "Find work", path: "/jobs", locked: true, href: "/membership?next=%2Fjobs" });
    expect(pricing).toEqual({ title: "Pricing", path: "/pricing", locked: false, href: "/pricing" });
    expect(resolveNavLinks([{ title: "Find work", href: toRoute("/jobs") }], locked, false)[0]?.href).toBe("/jobs");
    expect(String(membershipHref("/client/jobs?status=open"))).toBe("/membership?next=%2Fclient%2Fjobs%3Fstatus%3Dopen");
  });

  it("has the required header and footer entries", () => {
    expect(PUBLIC_NAV.header.map((link) => [link.title, String(link.href)])).toEqual([
      ["Find work", "/jobs"],
      ["Find talent", "/freelancers"],
      ["Explore", "/explore"],
      ["Pricing", "/pricing"],
    ]);
    expect(PUBLIC_NAV.footer.map((group) => group.title)).toEqual(["Marketplace", "Company", "Legal"]);
    // §28: every policy page is linked from the footer of every public page.
    expect(PUBLIC_NAV.footer.find((group) => group.title === "Legal")?.links.map((link) => String(link.href))).toEqual([
      "/terms",
      "/privacy",
      "/refund-policy",
      "/shipping-policy",
    ]);
  });
});

describe.each([
  ["freelancer", FREELANCER_NAV],
  ["client", CLIENT_NAV],
] as const)("%s nav locks", (_area, config) => {
  it("lock exactly the §24 member-only routes of the area for viewers without access", () => {
    const paths = navPathsOf(config);
    const expected = paths.filter((path) => memberRoutes.has(path)).sort();
    expect(expected.length).toBeGreaterThan(0);
    expect(lockedNavPaths({ membership: { hasAccess: false } }, paths).sort()).toEqual(expected);
    expect(lockedNavPaths({ membership: { hasAccess: true } }, paths)).toEqual([]);
  });
});

describe("PATHS", () => {
  it("contains only §24 routes", () => {
    for (const value of flattenPaths(PATHS)) expect(allRoutes, value).toContain(value);
  });
});

describe("isNavItemActive", () => {
  const jobs = navItemsOf(CLIENT_NAV).find((item) => item.title === "Jobs");
  const overview = navItemsOf(ADMIN_NAV).find((item) => item.title === "Overview");

  it("matches the item, its sub-paths and its declared routes", () => {
    expect(jobs).toBeDefined();
    if (!jobs) return;
    expect(isNavItemActive(jobs, "/client/jobs")).toBe(true);
    expect(isNavItemActive(jobs, "/client/jobs/create")).toBe(true);
    expect(isNavItemActive(jobs, "/client/jobs/65f0c0ffee0000000000abcd/edit")).toBe(true);
    expect(isNavItemActive(jobs, "/client/applications")).toBe(false);
  });

  it("matches area homes exactly", () => {
    expect(overview).toBeDefined();
    if (!overview) return;
    expect(isNavItemActive(overview, "/admin")).toBe(true);
    expect(isNavItemActive(overview, "/admin/users")).toBe(false);
  });
});

function subject(role: Role | null, onboardingComplete: boolean, status: MembershipStatus = "ACTIVE"): DashboardSubject {
  const hasAccess = status === "ACTIVE" || status === "STAFF" || status === "DEMO";
  return { role, onboardingComplete, membership: { status, hasAccess } };
}

describe("dashboardHrefFor", () => {
  it("routes each role to its area home and unfinished onboarding to /onboarding", () => {
    expect(String(dashboardHrefFor(subject("FREELANCER", true)))).toBe("/dashboard");
    expect(String(dashboardHrefFor(subject("CLIENT", true)))).toBe("/client/dashboard");
    expect(String(dashboardHrefFor(subject("ADMIN", true, "STAFF")))).toBe("/admin");
    expect(String(dashboardHrefFor(subject("SUPER_ADMIN", true, "STAFF")))).toBe("/admin");
    expect(String(dashboardHrefFor(subject("CLIENT", false)))).toBe("/onboarding");
    expect(String(dashboardHrefFor(subject(null, false, "NONE")))).toBe("/onboarding");
  });

  it("sends clients and freelancers without membership access to /membership", () => {
    expect(String(dashboardHrefFor(subject("FREELANCER", true, "NONE")))).toBe("/membership");
    expect(String(dashboardHrefFor(subject("CLIENT", true, "EXPIRED")))).toBe("/membership");
    expect(String(dashboardHrefFor(subject("CLIENT", true, "DEMO")))).toBe("/client/dashboard");
    const open = { checkoutOpen: true };
    expect(dashboardLabelFor(subject("FREELANCER", true, "NONE"), open)).toBe("Become a member");
    expect(dashboardLabelFor(subject("FREELANCER", true, "EXPIRED"), open)).toBe("Renew membership");
    expect(dashboardLabelFor(subject("CLIENT", false, "NONE"), open)).toBe("Continue setup");
    expect(dashboardLabelFor(subject("CLIENT", true), open)).toBe("Go to dashboard");
  });

  it("never offers to become a member or renew while membership checkout is closed", () => {
    const closed = { checkoutOpen: false };
    expect(dashboardLabelFor(subject("FREELANCER", true, "NONE"), closed)).toBe("About membership");
    expect(dashboardLabelFor(subject("CLIENT", true, "EXPIRED"), closed)).toBe("About membership");
    expect(dashboardLabelFor(subject("CLIENT", true, "FAILED"), closed)).toBe("About membership");
    expect(dashboardLabelFor(subject("CLIENT", false, "NONE"), closed)).toBe("Continue setup");
    expect(dashboardLabelFor(subject("FREELANCER", true), closed)).toBe("Go to dashboard");
    expect(dashboardLabelFor(subject("ADMIN", true, "STAFF"), closed)).toBe("Go to dashboard");
    // The link itself still leads to /membership, which shows prices, terms and the closed-checkout note.
    expect(String(dashboardHrefFor(subject("FREELANCER", true, "NONE")))).toBe("/membership");
  });

  it("agrees with postAuthRedirect without a next path", () => {
    const roles: (Role | null)[] = ["FREELANCER", "CLIENT", "ADMIN", "SUPER_ADMIN", null];
    const statuses: MembershipStatus[] = ["ACTIVE", "DEMO", "PENDING", "FAILED", "EXPIRED", "NONE"];
    for (const role of roles) {
      for (const onboardingComplete of [true, false]) {
        for (const status of statuses) {
          const viewer = subject(role, onboardingComplete && role !== null, role === "ADMIN" || role === "SUPER_ADMIN" ? "STAFF" : status);
          expect(String(dashboardHrefFor(viewer)), JSON.stringify(viewer)).toBe(String(postAuthRedirect(viewer)));
        }
      }
    }
  });
});
