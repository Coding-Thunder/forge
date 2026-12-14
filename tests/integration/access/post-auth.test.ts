import { describe, expect, it } from "vitest";
import { signInAction } from "@/server/actions/auth";
import { type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { createPasswordUser, requestFrom, TEST_PASSWORD } from "../auth/helpers";

/**
 * Where signing in leads (docs/ARCHITECTURE.md §18 `postAuthRedirect`), for
 * every membership state, with and without a `next` path, and against open
 * redirects and loops.
 */

setupTestDatabase();

const WITHOUT_ACCESS = ["none", "pending", "failed", "expired", "refunded", "revoked"] as const satisfies readonly MembershipFixture[];

let ip = 0;
async function signInAs(options: Parameters<typeof createPasswordUser>[0], next?: string) {
  const user = await createPasswordUser(options);
  ip += 1;
  requestFrom(`198.51.100.${ip}`);
  const result = await signInAction({ email: user.email, password: TEST_PASSWORD, ...(next === undefined ? {} : { next }) });
  expect(result.ok, JSON.stringify(result)).toBe(true);
  return result.ok ? result.data.redirectTo : "";
}

describe("signing in", () => {
  it.each(WITHOUT_ACCESS)("%s: clients and freelancers go to /membership first, keeping a safe next path", async (fixture) => {
    expect(await signInAs({ role: "FREELANCER", membership: fixture })).toBe("/membership");
    expect(await signInAs({ role: "CLIENT", membership: fixture }, "/client/jobs?status=open")).toBe(
      `/membership?next=${encodeURIComponent("/client/jobs?status=open")}`,
    );
  });

  it.each(["active", "complimentary"] as const)("%s: members go to next or their home", async (fixture) => {
    expect(await signInAs({ role: "FREELANCER", membership: fixture })).toBe("/dashboard");
    expect(await signInAs({ role: "CLIENT", membership: fixture })).toBe("/client/dashboard");
    expect(await signInAs({ role: "CLIENT", membership: fixture }, "/jobs/react-developer-2k3f")).toBe("/jobs/react-developer-2k3f");
  });

  it("sends staff to the console and unfinished accounts to onboarding", async () => {
    expect(await signInAs({ role: "ADMIN" })).toBe("/admin");
    expect(await signInAs({ role: "SUPER_ADMIN" }, "/admin/settings")).toBe("/admin/settings");
    expect(await signInAs({ role: null }, "/client/jobs")).toBe("/onboarding");
  });

  it.each([
    "//evil.example",
    "/\\evil.example",
    "/.//evil.example",
    "/%2e%2e//evil.example",
    "https://evil.example/client/jobs",
    "javascript:alert(1)",
    "/api/files/private/a.pdf",
    "/login?next=/client/jobs",
  ])("never follows the unsafe next %j", async (next) => {
    expect(await signInAs({ role: "CLIENT", membership: "active" }, next)).toBe("/client/dashboard");
    expect(await signInAs({ role: "CLIENT", membership: "none" }, next)).toBe("/membership");
  });

  it("never nests the membership page inside its own next, and never sends a role to the other area", async () => {
    expect(await signInAs({ role: "CLIENT", membership: "pending" }, "/membership/status?tx=65f0c0ffee0000000000abcd")).toBe(
      "/membership/status?tx=65f0c0ffee0000000000abcd",
    );
    expect(await signInAs({ role: "FREELANCER", membership: "none" }, "/membership")).toBe("/membership");
    expect(await signInAs({ role: "FREELANCER", membership: "active" }, "/client/jobs")).toBe("/dashboard");
    expect(await signInAs({ role: "FREELANCER", membership: "none" }, "/admin")).toBe("/membership");
  });
});
