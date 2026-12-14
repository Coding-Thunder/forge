import { describe, expect, it } from "vitest";
import { dashboardHeading, firstName, greetingFor } from "@/components/dashboard/greeting";

/** 14 Dec 2026 at `time` in India (UTC+05:30). */
function india(time: string): Date {
  return new Date(`2026-12-14T${time}+05:30`);
}

describe("greetingFor", () => {
  it.each([
    ["00:00:00", "Good morning"],
    ["08:00:00", "Good morning"],
    ["11:59:59", "Good morning"],
    ["12:00:00", "Good afternoon"],
    ["16:59:59", "Good afternoon"],
    ["17:00:00", "Good evening"],
    ["23:59:59", "Good evening"],
  ])("greets at %s in India with %s", (time, greeting) => {
    expect(greetingFor("Meera Iyer", india(time))).toBe(`${greeting}, Meera`);
  });

  it("follows the time in India, not the server's", () => {
    // 07:00 UTC is 12:30 in India.
    expect(greetingFor("Meera Iyer", new Date("2026-12-14T07:00:00.000Z"))).toBe("Good afternoon, Meera");
  });

  it("uses the first name and leaves it out when there is none", () => {
    expect(firstName("  Meera   Iyer ")).toBe("Meera");
    expect(firstName("Kabir")).toBe("Kabir");
    expect(greetingFor("   ", india("09:00:00"))).toBe("Good morning");
  });
});

describe("dashboardHeading", () => {
  it("greets the account owner", () => {
    expect(dashboardHeading({ fullName: "Meera Iyer", supportView: null }, india("18:00:00"))).toBe("Good evening, Meera");
  });

  it("names the account during an admin support view", () => {
    const supportView = { adminId: "admin", targetUserId: "user" };
    expect(dashboardHeading({ fullName: "Meera Iyer", supportView }, india("18:00:00"))).toBe("Meera Iyer's dashboard");
    expect(dashboardHeading({ fullName: " ", supportView }, india("18:00:00"))).toBe("Dashboard");
  });
});
