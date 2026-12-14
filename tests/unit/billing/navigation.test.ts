import { describe, expect, it } from "vitest";
import { firstParam, membershipNextPath, planFromQuery } from "@/server/services/billing/navigation";

/** Where the membership pages continue to once a membership is active (§18). */

const freelancer = { role: "FREELANCER" as const, onboardingComplete: true };
const client = { role: "CLIENT" as const, onboardingComplete: true };

describe("membershipNextPath", () => {
  it("keeps a safe path the role can open", () => {
    expect(membershipNextPath(freelancer, "/dashboard/jobs?q=react")).toBe("/dashboard/jobs?q=react");
    expect(membershipNextPath(client, "/client/jobs/create")).toBe("/client/jobs/create");
    expect(membershipNextPath(freelancer, "/jobs/senior-react-developer")).toBe("/jobs/senior-react-developer");
  });

  it("falls back to the role's home for missing, unsafe or foreign paths", () => {
    expect(membershipNextPath(freelancer, undefined)).toBe("/dashboard");
    expect(membershipNextPath(client, null)).toBe("/client/dashboard");
    expect(membershipNextPath(freelancer, "https://evil.example/phish")).toBe("/dashboard");
    expect(membershipNextPath(freelancer, "//evil.example")).toBe("/dashboard");
    expect(membershipNextPath(freelancer, "/client/jobs/create")).toBe("/dashboard");
    expect(membershipNextPath(client, "/admin/users")).toBe("/client/dashboard");
  });

  it("never continues to a membership page, so checkout cannot loop", () => {
    expect(membershipNextPath(freelancer, "/membership")).toBe("/dashboard");
    expect(membershipNextPath(freelancer, "/membership/status?tx=abc")).toBe("/dashboard");
    expect(membershipNextPath(client, "/membership?next=%2Fclient%2Fjobs")).toBe("/client/dashboard");
  });

  it("returns to the setup wizard while onboarding is unfinished", () => {
    expect(membershipNextPath({ role: "FREELANCER", onboardingComplete: false }, "/dashboard/jobs")).toBe("/onboarding");
  });
});

describe("query helpers", () => {
  it("reads ?plan= in any case", () => {
    expect(planFromQuery("annual")).toBe("ANNUAL");
    expect(planFromQuery("MONTHLY")).toBe("MONTHLY");
    expect(planFromQuery("weekly")).toBeUndefined();
    expect(planFromQuery(undefined)).toBeUndefined();
  });

  it("takes the first value of a repeated parameter", () => {
    expect(firstParam(["a", "b"])).toBe("a");
    expect(firstParam("a")).toBe("a");
    expect(firstParam(undefined)).toBeUndefined();
  });
});
