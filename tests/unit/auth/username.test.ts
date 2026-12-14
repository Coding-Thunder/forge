import { describe, expect, it } from "vitest";
import { isReservedUsername, isValidUsernameFormat } from "@/lib/domain/reserved-usernames";
import { usernameBase, usernameCandidate } from "@/server/auth/username";

describe("usernameBase", () => {
  it.each([
    ["Priya Sharma", undefined, "priya-sharma"],
    ["José Álvarez-Núñez", undefined, "jose-alvarez-nunez"],
    ["  ANIL   kumar  ", undefined, "anil-kumar"],
    ["Venkata Subramanian Raghunathan", undefined, "venkata-subramanian"],
    ["Admin Raj", undefined, "raj"],
    ["Support Team Lead", undefined, "team-lead"],
    ["李小龙", "xiaolong.li@example.com", "xiaolong-li"],
    ["", "", "member"],
    ["A", "b@example.com", "member"],
    ["Forge", "forge@example.com", "member"],
  ])("%s / %s -> %s", (name, email, expected) => {
    expect(usernameBase(name, email)).toBe(expected);
  });
});

describe("usernameCandidate", () => {
  it("adds the suffix and always yields a valid, unreserved username", () => {
    expect(usernameCandidate("Priya Sharma", null, "k3x9")).toBe("priya-sharma-k3x9");
    for (const name of ["Admin", "Support Desk", "Official FORGE", "Z", "Ünïcödé Nämé", "x".repeat(80)]) {
      const candidate = usernameCandidate(name, "someone@example.com");
      expect(isValidUsernameFormat(candidate), candidate).toBe(true);
      expect(isReservedUsername(candidate), candidate).toBe(false);
    }
  });
});
