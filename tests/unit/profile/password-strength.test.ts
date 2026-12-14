import { describe, expect, it } from "vitest";
import { passwordStrength } from "@/components/auth/password-strength";
import { PASSWORD_MIN_LENGTH } from "@/lib/validation/auth";

describe("passwordStrength", () => {
  it("explains the length rule before anything is typed", () => {
    const result = passwordStrength("");
    expect(result.level).toBe(0);
    expect(result.label).toBe("");
    expect(result.hint).toContain(String(PASSWORD_MIN_LENGTH));
  });

  it("counts the characters still missing below the minimum length", () => {
    expect(passwordStrength("abcdefgh")).toEqual({ level: 1, label: "Too short", hint: "Add 2 more characters." });
    expect(passwordStrength("abcdefghi")).toEqual({ level: 1, label: "Too short", hint: "Add 1 more character." });
  });

  it("flags repeated characters, common passwords and the person's own details as weak", () => {
    expect(passwordStrength("aaaaaaaaaaaa").label).toBe("Weak");
    expect(passwordStrength("abababababab").label).toBe("Weak");
    expect(passwordStrength("MyPassword2026!").label).toBe("Weak");
    expect(passwordStrength("qwerty-garden-7").label).toBe("Weak");
    expect(passwordStrength("Meera#Garden91", ["Meera Iyer", "meera.iyer@example.com"]).label).toBe("Weak");
    expect(passwordStrength("Garden#Iyer2026", ["Meera Iyer"]).label).toBe("Weak");
  });

  it("ignores short name fragments", () => {
    // "Li" (2 characters) is too short to count as a personal fragment.
    expect(passwordStrength("li-orchid-lantern-27", ["Li Wei"]).label).toBe("Strong");
  });

  it("grades by length and character variety", () => {
    expect(passwordStrength("orchidlamp")).toMatchObject({ level: 2, label: "Fair" });
    expect(passwordStrength("Orchid-lamp7")).toMatchObject({ level: 3, label: "Good" });
    expect(passwordStrength("orchidlampriver")).toMatchObject({ level: 2, label: "Fair" });
    expect(passwordStrength("orchidlampriverx")).toMatchObject({ level: 3, label: "Good" });
    expect(passwordStrength("Orchid-lamp-71")).toMatchObject({ level: 4, label: "Strong" });
    expect(passwordStrength("orchid lamp river song")).toMatchObject({ level: 4, label: "Strong" });
  });

  it("never blocks: every result is advisory text", () => {
    for (const password of ["", "a", "aaaaaaaaaaaa", "Orchid-lamp-71"]) {
      const result = passwordStrength(password);
      expect(result.hint.length).toBeGreaterThan(0);
      expect(result.hint).not.toMatch(/!/);
    }
  });
});
