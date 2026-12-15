import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
  startSupportViewSchema,
} from "@/lib/validation/auth";
import { zodIssuesToFieldErrors } from "@/server/actions/_lib/action";

/** Field errors the way server actions report them. */
function errorsOf(schema: z.ZodType, input: unknown): Record<string, string[]> {
  const result = schema.safeParse(input);
  return result.success ? {} : zodIssuesToFieldErrors(result.error.issues);
}

const PASSWORD = "correct horse battery";

describe("sign in", () => {
  it("normalises the email and the next path", () => {
    expect(signInSchema.parse({ email: "  Priya@Example.COM ", password: "x", next: "" })).toEqual({
      email: "priya@example.com",
      password: "x",
      next: null,
    });
    expect(signInSchema.parse({ email: "a@b.co", password: "x" }).next).toBeNull();
    expect(signInSchema.parse({ email: "a@b.co", password: "x", next: "/jobs" }).next).toBe("/jobs");
  });

  it("does not apply the new-password rules to existing passwords", () => {
    expect(errorsOf(signInSchema, { email: "a@b.co", password: "short" })).toEqual({});
    expect(errorsOf(signInSchema, { email: "not-an-email", password: "" })).toEqual({
      email: ["Enter a valid email address."],
      password: ["Enter your password."],
    });
  });
});

describe("sign up", () => {
  const valid = { fullName: "Priya Sharma", email: "priya@example.com", password: PASSWORD, confirmPassword: PASSWORD, acceptTerms: true };

  it("accepts a complete form", () => {
    expect(signUpSchema.parse({ ...valid, fullName: "  Priya Sharma  " }).fullName).toBe("Priya Sharma");
  });

  it("explains each problem on its field", () => {
    expect(errorsOf(signUpSchema, { ...valid, fullName: " P ", password: "123456789", confirmPassword: "x", acceptTerms: false })).toEqual({
      fullName: ["Enter your full name."],
      password: ["Use at least 10 characters."],
      acceptTerms: ["Accept the terms and the privacy policy to continue."],
      confirmPassword: ["The passwords do not match."],
    });
    expect(errorsOf(signUpSchema, { ...valid, password: " ".repeat(12), confirmPassword: " ".repeat(12) })).toEqual({
      password: ["The password cannot be only spaces."],
    });
    expect(errorsOf(signUpSchema, { ...valid, password: "x".repeat(129), confirmPassword: "x".repeat(129) })).toEqual({
      password: ["Use at most 128 characters."],
    });
  });

  it("refuses the reserved .invalid domain that sample accounts use (§17)", () => {
    for (const email of ["someone@demo.forge.invalid", "Someone@Example.INVALID", "team@forge.invalid"]) {
      expect(errorsOf(signUpSchema, { ...valid, email })).toEqual({ email: ["Use an email address that can receive mail."] });
    }
    expect(errorsOf(signUpSchema, { ...valid, email: "priya@invalid.example.com" })).toEqual({});
  });
});

describe("password reset and change", () => {
  it("requires a token and matching passwords to reset", () => {
    expect(resetPasswordSchema.parse({ token: " abc ", password: PASSWORD, confirmPassword: PASSWORD }).token).toBe("abc");
    expect(errorsOf(resetPasswordSchema, { token: "  ", password: PASSWORD, confirmPassword: `${PASSWORD}!` })).toEqual({
      token: ["This reset link is incomplete. Request a new one."],
      confirmPassword: ["The passwords do not match."],
    });
  });

  it("requires a different new password", () => {
    expect(errorsOf(changePasswordSchema, { currentPassword: PASSWORD, newPassword: PASSWORD, confirmPassword: PASSWORD })).toEqual({
      newPassword: ["Choose a password that is different from your current one."],
    });
    expect(
      errorsOf(changePasswordSchema, { currentPassword: "old password", newPassword: PASSWORD, confirmPassword: PASSWORD }),
    ).toEqual({});
  });

  it("validates the address for reset and verification links", () => {
    expect(forgotPasswordSchema.parse({ email: "ANIL@example.com" }).email).toBe("anil@example.com");
    expect(resendVerificationSchema.parse({})).toEqual({});
    expect(errorsOf(resendVerificationSchema, { email: "nope" })).toEqual({ email: ["Enter a valid email address."] });
  });
});

describe("support view", () => {
  it("needs a user id and a real reason", () => {
    expect(startSupportViewSchema.parse({ userId: "6750A1B2C3D4E5F601234567", reason: "  Checking a payout report.  " })).toEqual({
      userId: "6750a1b2c3d4e5f601234567",
      reason: "Checking a payout report.",
    });
    expect(errorsOf(startSupportViewSchema, { userId: "123", reason: "  why  " })).toEqual({
      userId: ["Invalid id."],
      reason: ["Enter at least 10 characters."],
    });
    expect(errorsOf(startSupportViewSchema, { userId: "6750a1b2c3d4e5f601234567", reason: "x".repeat(501) })).toEqual({
      reason: ["Use at most 500 characters."],
    });
  });
});

describe("zodIssuesToFieldErrors", () => {
  it("keys nested paths with dots, puts form-level issues under root and drops duplicates", () => {
    const schema = z
      .object({ items: z.array(z.object({ name: z.string().min(2, "Too short.") })) })
      .refine(() => false, "The form is not valid.")
      .refine(() => false, "The form is not valid.");
    expect(errorsOf(schema, { items: [{ name: "ok" }, { name: "x" }] })).toEqual({
      "items.1.name": ["Too short."],
      root: ["The form is not valid."],
    });
  });
});
