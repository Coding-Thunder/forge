import { describe, expect, it } from "vitest";
import {
  changePasswordAction,
  requestPasswordResetAction,
  resendVerificationAction,
  resetPasswordAction,
  signInAction,
  signOutAction,
  signUpAction,
} from "@/server/actions/auth";
import { getAuth } from "@/server/auth/auth";
import { getViewer } from "@/server/auth/viewer";
import { AuditLogModel } from "@/server/models/audit-log";
import { NotificationModel } from "@/server/models/notification";
import { UserModel } from "@/server/models/user";
import { setupTestDatabase } from "../../helpers/db";
import { setCookies } from "../../helpers/next";
import { createPlatformSettings } from "../../factories";
import { createPasswordUser, emailsTo, linkIn, requestFrom, signIn, TEST_PASSWORD, uniqueEmail } from "./helpers";

setupTestDatabase();

async function sessionCount(userId: string): Promise<number> {
  const context = await (await getAuth()).$context;
  return (await context.internalAdapter.listSessions(userId)).length;
}

describe("sign-up", () => {
  it("creates the account with defaults, sends a verification email and audits it", async () => {
    requestFrom("203.0.113.10");
    const email = uniqueEmail("signup");
    const result = await signUpAction({
      fullName: "Kabir Menon",
      email,
      password: TEST_PASSWORD,
      confirmPassword: TEST_PASSWORD,
      acceptTerms: true,
    });
    expect(result).toEqual({ ok: true, data: { redirectTo: "/onboarding" } });

    const user = await UserModel.findOne({ email }).lean();
    expect(user).not.toBeNull();
    expect(user?.fullName).toBe("Kabir Menon");
    expect(user?.role ?? null).toBeNull();
    expect(user?.status).toBe("ACTIVE");
    expect(user?.isDemo).toBe(false);
    expect(user?.emailVerified).toBe(false);
    expect(user?.username).toMatch(/^kabir-menon-[a-z0-9]{4}$/);
    expect(user?.onboarding).toMatchObject({ step: 2, completedAt: null });
    expect(user?.notificationPrefs).toMatchObject({ emailMessages: true, emailProposals: true, emailContracts: true });
    expect(user?.authProviders).toContain("credential");

    const emails = await emailsTo(email);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ subject: "Verify your email address", status: "SENT", category: "AUTH", transport: "outbox" });
    expect(linkIn(emails[0]!, "/api/auth/verify-email")).toContain("callbackURL=");

    const audit = await AuditLogModel.findOne({ action: "auth.signed_up" }).lean();
    expect(audit?.targetUser?.toHexString()).toBe(user?._id.toHexString());
    expect(audit?.metadata).toMatchObject({ acceptedTerms: true });
    expect(audit?.ip).toBe("203.0.113.10");
  });

  it("never lets sign-up set role, status or demo flags", async () => {
    requestFrom("203.0.113.11");
    const email = uniqueEmail("sneaky");
    const result = await signUpAction({
      fullName: "Isha Rao",
      email,
      password: TEST_PASSWORD,
      confirmPassword: TEST_PASSWORD,
      acceptTerms: true,
      ...{ role: "SUPER_ADMIN", status: "ACTIVE", isDemo: true },
    });
    expect(result.ok).toBe(true);
    const user = await UserModel.findOne({ email }).lean();
    expect(user?.role ?? null).toBeNull();
    expect(user?.isDemo).toBe(false);
  });

  it("never stores privileged fields, even when Better Auth is called directly", async () => {
    // input: false fields: Better Auth drops those with a default and refuses the others.
    const attempts: [string, unknown, unknown][] = [
      ["role", "SUPER_ADMIN", null],
      ["status", "BANNED", "ACTIVE"],
      ["isDemo", true, false],
      ["isShowcase", true, false],
      ["username", "chosen-name", "generated"],
      ["deletedAt", new Date("2026-01-01T00:00:00Z"), "refused"],
    ];
    for (const [field, value, expected] of attempts) {
      const email = uniqueEmail("direct");
      const refused = await (await getAuth())
        .api.signUpEmail({ body: { name: "Isha Rao", email, password: TEST_PASSWORD, [field]: value } })
        .then(
          () => false,
          () => true,
        );
      const user = await UserModel.findOne({ email }).lean<Record<string, unknown>>();
      if (expected === "refused") {
        expect(refused, field).toBe(true);
        expect(user, field).toBeNull();
        continue;
      }
      expect(refused, field).toBe(false);
      expect(user, field).not.toBeNull();
      const stored = user?.[field];
      if (expected === "generated") expect(stored, field).not.toBe(value);
      else expect(stored ?? null, field).toEqual(expected);
    }
  });

  it("reports an existing email on the email field", async () => {
    const existing = await createPasswordUser();
    requestFrom("203.0.113.12");
    const result = await signUpAction({
      fullName: "Someone Else",
      email: existing.email,
      password: TEST_PASSWORD,
      confirmPassword: TEST_PASSWORD,
      acceptTerms: true,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("VALIDATION");
    expect(result.error.fieldErrors?.email?.[0]).toMatch(/already exists/);
  });

  it("validates the form before touching Better Auth", async () => {
    requestFrom("203.0.113.13");
    const result = await signUpAction({
      fullName: "A",
      email: "not-an-email",
      password: "short",
      confirmPassword: "different",
      acceptTerms: false,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("VALIDATION");
    expect(Object.keys(result.error.fieldErrors ?? {})).toEqual(
      expect.arrayContaining(["fullName", "email", "password", "acceptTerms"]),
    );
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it("is refused while registrations are closed", async () => {
    await createPlatformSettings({ features: { registrationsOpen: false } });
    requestFrom("203.0.113.14");
    const result = await signUpAction({
      fullName: "Late Comer",
      email: uniqueEmail("closed"),
      password: TEST_PASSWORD,
      confirmPassword: TEST_PASSWORD,
      acceptTerms: true,
    });
    expect(result).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });
});

describe("sign-in", () => {
  it("signs in and sends each role to its home", async () => {
    const freelancer = await createPasswordUser({ role: "FREELANCER", member: true });
    const client = await createPasswordUser({ role: "CLIENT", member: true });
    const admin = await createPasswordUser({ role: "ADMIN" });
    const fresh = await createPasswordUser({ role: null });

    requestFrom("198.51.100.1");
    expect(await signInAction({ email: freelancer.email, password: TEST_PASSWORD })).toEqual({
      ok: true,
      data: { redirectTo: "/dashboard" },
    });
    expect(await signInAction({ email: client.email, password: TEST_PASSWORD, next: "/client/jobs" })).toEqual({
      ok: true,
      data: { redirectTo: "/client/jobs" },
    });
    expect(await signInAction({ email: admin.email, password: TEST_PASSWORD, next: "https://evil.example/x" })).toEqual({
      ok: true,
      data: { redirectTo: "/admin" },
    });
    expect(await signInAction({ email: fresh.email, password: TEST_PASSWORD, next: "/dashboard" })).toEqual({
      ok: true,
      data: { redirectTo: "/onboarding" },
    });
    expect(await sessionCount(freelancer.userId)).toBe(1);
  });

  it("sends clients and freelancers without a membership to /membership first", async () => {
    const freelancer = await createPasswordUser({ role: "FREELANCER", membership: "none" });
    const client = await createPasswordUser({ role: "CLIENT", membership: "expired" });
    requestFrom("198.51.100.2");
    expect(await signInAction({ email: freelancer.email, password: TEST_PASSWORD })).toEqual({
      ok: true,
      data: { redirectTo: "/membership" },
    });
    expect(await signInAction({ email: client.email, password: TEST_PASSWORD, next: "/client/jobs" })).toEqual({
      ok: true,
      data: { redirectTo: "/membership?next=%2Fclient%2Fjobs" },
    });
  });

  it("rejects a wrong password without saying which part was wrong and audits it", async () => {
    const user = await createPasswordUser();
    requestFrom("198.51.100.2");
    const wrong = await signInAction({ email: user.email, password: "definitely-not-it" });
    const unknown = await signInAction({ email: uniqueEmail("nobody"), password: TEST_PASSWORD });
    expect(wrong).toEqual({ ok: false, error: { code: "UNAUTHENTICATED", message: "The email or password is incorrect." } });
    expect(unknown).toEqual(wrong);
    const audits = await AuditLogModel.find({ action: "auth.sign_in_failed" }).lean();
    expect(audits).toHaveLength(2);
    expect(audits.some((entry) => entry.targetUser?.toHexString() === user.userId)).toBe(true);
    expect(JSON.stringify(audits)).not.toContain("definitely-not-it");
  });

  it("refuses suspended, deleted and demo accounts", async () => {
    const suspended = await createPasswordUser();
    await UserModel.updateOne({ _id: suspended.userId }, { $set: { status: "SUSPENDED" } });
    const deleted = await createPasswordUser();
    await UserModel.updateOne({ _id: deleted.userId }, { $set: { deletedAt: new Date() } });
    const demo = await createPasswordUser({ isDemo: true, isShowcase: false });
    const showcase = await createPasswordUser({ isDemo: true, isShowcase: true });

    requestFrom("198.51.100.3");
    const suspendedResult = await signInAction({ email: suspended.email, password: TEST_PASSWORD });
    expect(suspendedResult).toMatchObject({ ok: false, error: { code: "FORBIDDEN", message: expect.stringMatching(/suspended/) } });
    expect(await signInAction({ email: deleted.email, password: TEST_PASSWORD })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN", message: "This account no longer exists." },
    });
    expect(await signInAction({ email: demo.email, password: TEST_PASSWORD })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN", message: expect.stringMatching(/Sample accounts/) },
    });
    // Showcase logins are off by default.
    expect(await signInAction({ email: showcase.email, password: TEST_PASSWORD })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    expect(await sessionCount(suspended.userId)).toBe(0);
    expect(await sessionCount(showcase.userId)).toBe(0);
  });

  it("limits attempts per email address", async () => {
    const user = await createPasswordUser();
    const results = [];
    for (let attempt = 0; attempt < 9; attempt += 1) {
      requestFrom(`192.0.2.${attempt + 1}`);
      results.push(await signInAction({ email: user.email, password: "wrong-password-123" }));
    }
    expect(results.slice(0, 8).every((result) => !result.ok && result.error.code === "UNAUTHENTICATED")).toBe(true);
    expect(results[8]).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
  });
});

describe("sessions", () => {
  it("resolves the viewer from the session cookie and forgets it after sign-out", async () => {
    const user = await createPasswordUser({ role: "CLIENT" });
    await signIn(user.email);
    const viewer = await getViewer();
    expect(viewer).toMatchObject({
      id: user.userId,
      role: "CLIENT",
      email: user.email,
      supportView: null,
      membership: { status: "ACTIVE", hasAccess: true },
    });

    requestFrom("198.51.100.20");
    const result = await signOutAction({});
    expect(result).toEqual({ ok: true, data: { redirectTo: "/" } });
    expect(await sessionCount(user.userId)).toBe(0);
    expect(await getViewer()).toBeNull();
  });

  it("drops the viewer as soon as an account is suspended", async () => {
    const user = await createPasswordUser();
    await signIn(user.email);
    expect(await getViewer()).not.toBeNull();
    await UserModel.updateOne({ _id: user.userId }, { $set: { status: "SUSPENDED" } });
    expect(await getViewer()).toBeNull();
  });

  it("ignores a forged session cookie", async () => {
    setCookies({ "forge.session_token": "forged.token-value" });
    expect(await getViewer()).toBeNull();
  });
});

describe("email verification", () => {
  it("verifies through the emailed link, signs the user in and sends a welcome email", async () => {
    requestFrom("203.0.113.30");
    const email = uniqueEmail("verify");
    await signUpAction({ fullName: "Diya Nair", email, password: TEST_PASSWORD, confirmPassword: TEST_PASSWORD, acceptTerms: true });
    const [verification] = await emailsTo(email);
    const link = linkIn(verification!, "/api/auth/verify-email");

    const response = await (await getAuth()).handler(new Request(link));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/verify-email?status=verified");
    expect(response.headers.getSetCookie().some((cookie) => cookie.startsWith("forge.session_token="))).toBe(true);

    const user = await UserModel.findOne({ email }).lean();
    expect(user?.emailVerified).toBe(true);
    const emails = await emailsTo(email);
    expect(emails.map((entry) => entry.subject)).toEqual(["Verify your email address", "Welcome to FORGE"]);
    expect(await AuditLogModel.countDocuments({ action: "auth.email_verified" })).toBe(1);
  });

  it("sends the user back with an error for a bad token", async () => {
    const response = await (await getAuth()).handler(
      new Request("http://localhost:3000/api/auth/verify-email?token=not-a-token&callbackURL=%2Fverify-email%3Fstatus%3Dverified"),
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toMatch(/^\/verify-email\?status=verified&error=/);
  });

  it("resends the link to unverified accounts and answers everyone the same way", async () => {
    const unverified = await createPasswordUser({ emailVerified: false });
    requestFrom("203.0.113.31");
    const sent = await resendVerificationAction({ email: unverified.email });
    const unknown = await resendVerificationAction({ email: uniqueEmail("ghost") });
    expect(sent).toMatchObject({ ok: true, message: expect.stringMatching(/verification link/) });
    expect(unknown).toEqual(sent);
    expect((await emailsTo(unverified.email)).map((entry) => entry.subject)).toEqual(["Verify your email address"]);
  });

  it("uses the signed-in user's address and needs one otherwise", async () => {
    requestFrom("203.0.113.32");
    expect(await resendVerificationAction({})).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    const user = await createPasswordUser({ emailVerified: false });
    await signIn(user.email);
    expect(await resendVerificationAction({})).toMatchObject({ ok: true });
    expect(await emailsTo(user.email)).toHaveLength(1);
  });
});

describe("password reset", () => {
  it("emails a single-use link that changes the password and signs out every device", async () => {
    const user = await createPasswordUser();
    await signIn(user.email);
    expect(await sessionCount(user.userId)).toBe(1);

    requestFrom("203.0.113.40");
    const requested = await requestPasswordResetAction({ email: user.email });
    expect(requested).toMatchObject({ ok: true, message: expect.stringMatching(/If an account exists/) });
    const [resetEmail] = await emailsTo(user.email);
    expect(resetEmail?.subject).toBe("Reset your FORGE password");

    // The emailed link goes through Better Auth, which redirects to the reset page with the token.
    const linkResponse = await (await getAuth()).handler(new Request(linkIn(resetEmail!, "/reset-password/")));
    expect(linkResponse.status).toBe(302);
    const location = new URL(linkResponse.headers.get("location") ?? "", "http://localhost:3000");
    expect(location.pathname).toBe("/reset-password");
    const token = location.searchParams.get("token");
    expect(token).toBeTruthy();

    const newPassword = "a brand new passphrase";
    const reset = await resetPasswordAction({ token: token ?? "", password: newPassword, confirmPassword: newPassword });
    expect(reset).toMatchObject({ ok: true, data: { redirectTo: "/login?reset=success" } });
    expect(await sessionCount(user.userId)).toBe(0);
    expect(await AuditLogModel.countDocuments({ action: "auth.password_reset" })).toBe(1);

    const again = await resetPasswordAction({ token: token ?? "", password: newPassword, confirmPassword: newPassword });
    expect(again).toMatchObject({ ok: false, error: { code: "VALIDATION", fieldErrors: { token: [expect.any(String)] } } });

    requestFrom("203.0.113.41");
    expect(await signInAction({ email: user.email, password: TEST_PASSWORD })).toMatchObject({ ok: false });
    expect(await signInAction({ email: user.email, password: newPassword })).toMatchObject({ ok: true });
  });

  it("answers unknown addresses exactly like known ones, without sending anything", async () => {
    requestFrom("203.0.113.42");
    const email = uniqueEmail("unknown");
    const result = await requestPasswordResetAction({ email });
    expect(result).toMatchObject({ ok: true, message: expect.stringMatching(/If an account exists/) });
    expect(await emailsTo(email)).toHaveLength(0);
  });
});

describe("change password", () => {
  it("checks the current password, keeps this session, signs out others and notifies", async () => {
    const user = await createPasswordUser();
    await signIn(user.email);
    // A second device.
    await (await getAuth()).api.signInEmail({ body: { email: user.email, password: TEST_PASSWORD } });
    expect(await sessionCount(user.userId)).toBe(2);

    const wrong = await changePasswordAction({
      currentPassword: "not my password",
      newPassword: "another strong passphrase",
      confirmPassword: "another strong passphrase",
    });
    expect(wrong).toMatchObject({ ok: false, error: { code: "VALIDATION", fieldErrors: { currentPassword: [expect.any(String)] } } });

    const changed = await changePasswordAction({
      currentPassword: TEST_PASSWORD,
      newPassword: "another strong passphrase",
      confirmPassword: "another strong passphrase",
    });
    expect(changed).toMatchObject({ ok: true, data: { changed: true } });
    expect(await sessionCount(user.userId)).toBe(1);
    expect(await NotificationModel.countDocuments({ user: user.userId, type: "ACCOUNT_UPDATED" })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: "auth.password_changed" })).toBe(1);
    expect((await emailsTo(user.email)).map((entry) => entry.subject)).toContain("Your FORGE password was changed");
  });

  it("needs a signed-in user", async () => {
    const result = await changePasswordAction({
      currentPassword: TEST_PASSWORD,
      newPassword: "another strong passphrase",
      confirmPassword: "another strong passphrase",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
  });
});

describe("HTTP surface", () => {
  it("serves the session endpoint but not the sign-in endpoint", async () => {
    const user = await createPasswordUser();
    const blocked = await (await getAuth()).handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: user.email, password: TEST_PASSWORD }),
      }),
    );
    expect(blocked.status).toBe(404);
    expect(await sessionCount(user.userId)).toBe(0);

    const session = await (await getAuth()).handler(new Request("http://localhost:3000/api/auth/get-session"));
    expect(session.status).toBe(200);
  });
});
