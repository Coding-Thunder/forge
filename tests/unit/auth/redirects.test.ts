import { describe, expect, it } from "vitest";
import type { Role } from "@/server/auth/rbac";
import {
  PATHNAME_HEADER,
  SEARCH_HEADER,
  getCurrentPath,
  homePathForRole,
  loginPathForCurrentRequest,
  membershipPathForCurrentRequest,
  postAuthRedirect,
  safeNextPath,
} from "@/server/auth/redirects";
import { setRequestHeaders } from "../../helpers/next";

describe("safeNextPath", () => {
  it.each([
    ["/jobs", "/jobs"],
    ["/jobs?q=react&page=2", "/jobs?q=react&page=2"],
    ["  /client/jobs/new  ", "/client/jobs/new"],
    ["/dashboard#proposals", "/dashboard#proposals"],
    ["/jobs/../admin", "/admin"],
  ])("keeps %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    "",
    "jobs",
    "//evil.example/path",
    "https://evil.example/",
    "/\\evil.example",
    "/jobs\nSet-Cookie: x",
    "/api/auth/sign-out",
    "/api",
    "/login",
    "/login/",
    "/register?next=/admin",
    "/reset-password?token=abc",
    `/${"a".repeat(2050)}`,
  ])("refuses %s", (input) => {
    expect(safeNextPath(input)).toBeNull();
  });

  // Dot segments are resolved before the checks: "/.//x" becomes "//x", which a
  // browser treats as a link to another site.
  it.each([
    "/.//evil.example",
    "/..//evil.example",
    "/a/..//evil.example/path?x=1",
    "/%2e%2e//evil.example",
    "/jobs/%2E%2E/%2E%2E//evil.example",
    "/./\\evil.example",
  ])("refuses %s, which resolves to another origin", (input) => {
    expect(safeNextPath(input)).toBeNull();
  });
});

describe("homePathForRole", () => {
  it.each([
    ["FREELANCER", "/dashboard"],
    ["CLIENT", "/client/dashboard"],
    ["ADMIN", "/admin"],
    ["SUPER_ADMIN", "/admin"],
    [null, "/onboarding"],
  ] as const)("%s goes to %s", (role, expected) => {
    expect(homePathForRole(role)).toBe(expected);
  });
});

describe("postAuthRedirect", () => {
  const member = (role: Role | null) => ({ role, onboardingComplete: true, membership: { hasAccess: true } });
  const nonMember = (role: Role | null) => ({ role, onboardingComplete: true, membership: { hasAccess: false } });

  it("sends people who have not finished onboarding to /onboarding", () => {
    expect(postAuthRedirect({ role: null, onboardingComplete: false, membership: { hasAccess: false } }, "/jobs")).toBe("/onboarding");
    expect(postAuthRedirect({ role: "CLIENT", onboardingComplete: false, membership: { hasAccess: true } })).toBe("/onboarding");
  });

  it("sends clients and freelancers without membership access to /membership, keeping a usable next", () => {
    expect(postAuthRedirect(nonMember("FREELANCER"))).toBe("/membership");
    expect(postAuthRedirect(nonMember("CLIENT"), "/client/jobs/new")).toBe("/membership?next=%2Fclient%2Fjobs%2Fnew");
    expect(postAuthRedirect(nonMember("CLIENT"), "/admin")).toBe("/membership");
    expect(postAuthRedirect(nonMember("FREELANCER"), "https://evil.example")).toBe("/membership");
  });

  it("follows next only into areas the role can open", () => {
    expect(postAuthRedirect(member("FREELANCER"), "/dashboard/proposals")).toBe("/dashboard/proposals");
    expect(postAuthRedirect(member("FREELANCER"), "/client/jobs")).toBe("/dashboard");
    expect(postAuthRedirect(member("FREELANCER"), "/admin")).toBe("/dashboard");
    expect(postAuthRedirect(member("CLIENT"), "/client/jobs/new?draft=1")).toBe("/client/jobs/new?draft=1");
    expect(postAuthRedirect(member("CLIENT"), "/dashboard")).toBe("/client/dashboard");
    expect(postAuthRedirect(member("CLIENT"), "/client-portal")).toBe("/client-portal");
    expect(postAuthRedirect(member("ADMIN"), "/admin/users")).toBe("/admin/users");
    expect(postAuthRedirect(member("SUPER_ADMIN"), "/onboarding")).toBe("/admin");
    expect(postAuthRedirect(member("CLIENT"), "/jobs/react-developer")).toBe("/jobs/react-developer");
  });

  it("falls back to the role's home for unsafe or missing next", () => {
    expect(postAuthRedirect(member("CLIENT"), "https://evil.example")).toBe("/client/dashboard");
    expect(postAuthRedirect(member("FREELANCER"), null)).toBe("/dashboard");
    expect(postAuthRedirect(member("ADMIN"))).toBe("/admin");
    expect(postAuthRedirect(member("CLIENT"), "/.//evil.example")).toBe("/client/dashboard");
    expect(postAuthRedirect(nonMember("FREELANCER"), "/..//evil.example")).toBe("/membership");
  });

  it("does not nest the membership page inside itself", () => {
    expect(postAuthRedirect(nonMember("CLIENT"), "/membership")).toBe("/membership");
    expect(postAuthRedirect(nonMember("FREELANCER"), "/membership/status?tx=65f0c0ffee0000000000abcd")).toBe(
      "/membership/status?tx=65f0c0ffee0000000000abcd",
    );
    expect(postAuthRedirect(nonMember("CLIENT"), "/membership?next=%2Fclient%2Fjobs")).toBe("/membership?next=%2Fclient%2Fjobs");
  });

  it("sends staff to the console and members to their dashboards", () => {
    expect(postAuthRedirect({ role: "SUPER_ADMIN", onboardingComplete: true, membership: { hasAccess: true } })).toBe("/admin");
    expect(postAuthRedirect(member("FREELANCER"))).toBe("/dashboard");
    expect(postAuthRedirect(member("CLIENT"))).toBe("/client/dashboard");
    // A role-less account always finishes onboarding first, whatever its membership says.
    expect(postAuthRedirect({ role: null, onboardingComplete: false, membership: { hasAccess: true } }, "/admin")).toBe("/onboarding");
  });
});

describe("current request path", () => {
  it("reads the proxy headers and builds the login link", async () => {
    setRequestHeaders({ [PATHNAME_HEADER]: "/client/jobs", [SEARCH_HEADER]: "?status=open" });
    expect(await getCurrentPath()).toBe("/client/jobs?status=open");
    expect(await loginPathForCurrentRequest()).toBe("/login?next=%2Fclient%2Fjobs%3Fstatus%3Dopen");
    expect(await membershipPathForCurrentRequest()).toBe("/membership?next=%2Fclient%2Fjobs%3Fstatus%3Dopen");
  });

  it("falls back to plain /login without usable headers", async () => {
    setRequestHeaders({});
    expect(await getCurrentPath()).toBe("/");
    expect(await loginPathForCurrentRequest()).toBe("/login");
    expect(await membershipPathForCurrentRequest()).toBe("/membership");
    setRequestHeaders({ [PATHNAME_HEADER]: "https://evil.example" });
    expect(await loginPathForCurrentRequest()).toBe("/login");
    setRequestHeaders({ [PATHNAME_HEADER]: "/.//evil.example" });
    expect(await loginPathForCurrentRequest()).toBe("/login");
    expect(await membershipPathForCurrentRequest()).toBe("/membership");
  });

  it.each([
    ["/membership", "?next=%2Fclient%2Fjobs"],
    ["/membership/status", "?tx=65f0c0ffee0000000000abcd"],
  ])("never points the shield's redirect on %s%s back at itself or nests it", async (pathname, search) => {
    setRequestHeaders({ [PATHNAME_HEADER]: pathname, [SEARCH_HEADER]: search });
    expect(await membershipPathForCurrentRequest()).toBe("/membership");
  });
});
