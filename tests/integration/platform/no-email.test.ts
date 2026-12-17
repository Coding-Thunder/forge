import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { requestPasswordResetAction, resendVerificationAction, resetPasswordAction, signInAction, signUpAction } from "@/server/actions/auth";
import { getAuth } from "@/server/auth/auth";
import { getViewer, requireActor } from "@/server/auth/viewer";
import { withTransaction } from "@/server/db/transaction";
import { queueEmail, sendEmail, waitForPendingEmails } from "@/server/email";
import { ConflictError, EmailNotVerifiedError, ForbiddenError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { EmailOutboxModel } from "@/server/models/email-outbox";
import { UserModel } from "@/server/models/user";
import { createPasswordResetLink } from "@/server/services/admin/users";
import { getProfileChecklist, scoreClientProfile } from "@/server/services/profile/completion";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { actorFromUser } from "../../factories";
import { createPasswordUser, requestFrom, signIn, TEST_PASSWORD, uniqueEmail } from "../auth/helpers";

/**
 * FORGE without an email provider (EMAIL_TRANSPORT=none, the production
 * default; docs/ARCHITECTURE.md §19): nothing is sent or recorded, the
 * verified-email requirement is waived without marking anyone verified, and
 * passwords are reset with an admin-issued one-time link.
 */

setupTestDatabase();

function emailOff(): void {
  vi.stubEnv("EMAIL_TRANSPORT", "none");
  resetEnvCache();
}

function emailOn(): void {
  vi.unstubAllEnvs();
  resetEnvCache();
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
});

async function sessionCount(userId: string): Promise<number> {
  const context = await (await getAuth()).$context;
  return (await context.internalAdapter.listSessions(userId)).length;
}

async function verificationCount(): Promise<number> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("No database connection");
  return db.collection("verifications").countDocuments();
}

async function actorFor(userId: string) {
  return actorFromUser(await UserModel.findById(userId).orFail());
}

const message = (to: string) => ({ to, subject: "Your proposal was shortlisted", html: "<p>Good news</p>", text: "Good news", category: "PROPOSALS" as const });

describe("sending email with EMAIL_TRANSPORT=none", () => {
  it("sends and records nothing, and never reports an email as sent", async () => {
    emailOff();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await sendEmail(message("asha@forge.test"))).toEqual({ status: "SKIPPED", outboxId: null });
    expect(await withTransaction(async (session) => queueEmail(message("asha@forge.test"), session))).toBe("SKIPPED");
    await waitForPendingEmails();
    expect(await EmailOutboxModel.countDocuments()).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("registration and verification with EMAIL_TRANSPORT=none", () => {
  it("signs up without sending or recording a verification email", async () => {
    emailOff();
    requestFrom("203.0.113.70");
    const email = uniqueEmail("noemail");
    const result = await signUpAction({ fullName: "Asha Rao", email, password: TEST_PASSWORD, confirmPassword: TEST_PASSWORD, acceptTerms: true });
    expect(result).toEqual({ ok: true, data: { redirectTo: "/onboarding" } });
    await waitForPendingEmails();
    expect(await EmailOutboxModel.countDocuments()).toBe(0);
    expect((await UserModel.findOne({ email }).lean())?.emailVerified).toBe(false);
  });

  it("waives the verified-email requirement without marking the account verified", async () => {
    const user = await createPasswordUser({ emailVerified: false });
    await signIn(user.email);
    expect(await getViewer()).toMatchObject({ emailVerified: false, emailVerificationAvailable: true });
    expect(await catchError(requireActor({ requireVerifiedEmail: true, membership: "exempt", allowIncompleteOnboarding: true }))).toBeInstanceOf(
      EmailNotVerifiedError,
    );

    emailOff();
    expect(await getViewer()).toMatchObject({ emailVerified: true, emailVerificationAvailable: false });
    await expect(requireActor({ requireVerifiedEmail: true, membership: "exempt", allowIncompleteOnboarding: true })).resolves.toMatchObject({
      id: user.userId,
    });
    expect((await UserModel.findById(user.userId).lean())?.emailVerified).toBe(false);

    emailOn();
    expect(await getViewer()).toMatchObject({ emailVerified: false, emailVerificationAvailable: true });
  });

  it("refuses to send verification or reset links, and creates no token", async () => {
    const user = await createPasswordUser({ emailVerified: false });
    emailOff();
    const before = await verificationCount();
    requestFrom("203.0.113.71");
    expect(await requestPasswordResetAction({ email: user.email })).toMatchObject({
      ok: false,
      error: { message: expect.stringMatching(/^FORGE doesn't send email yet, so passwords are reset by the FORGE team/) },
    });
    expect(await resendVerificationAction({ email: user.email })).toMatchObject({
      ok: false,
      error: { message: expect.stringMatching(/^FORGE doesn't send email yet, so there is no verification link to send/) },
    });
    expect(await verificationCount()).toBe(before);
    expect(await EmailOutboxModel.countDocuments()).toBe(0);
  });

  it("leaves the verify-email item out of the profile checklist and rescales the rest", async () => {
    const user = await createPasswordUser({ role: "CLIENT", emailVerified: false });
    expect((await getProfileChecklist(user.userId)).items.map((item) => item.key)).toContain("emailVerified");
    emailOff();
    expect((await getProfileChecklist(user.userId)).items.map((item) => item.key)).not.toContain("emailVerified");

    const everythingButEmail = {
      avatar: null,
      logo: "https://cdn.example.test/logo.png",
      emailVerified: false,
      companyName: "Kaveri Labs",
      description: "We build tools for teachers.",
      website: "https://kaveri.example.test",
      industry: null,
      hiringPreferences: { categoriesCount: 2, hasTypicalBudget: false, hasPreferredExperience: false },
    };
    expect(scoreClientProfile(everythingButEmail).percent).toBe(85);
    expect(scoreClientProfile(everythingButEmail, { emailVerification: false }).percent).toBe(100);
    // The full checklist weighs 100, so scores with the email item are unchanged.
    expect(scoreClientProfile({ ...everythingButEmail, emailVerified: true }).percent).toBe(100);
  });
});

describe("admin-issued password reset links", () => {
  it("give the owner a one-time link that changes the password and signs out every device", async () => {
    const superAdmin = await createPasswordUser({ role: "SUPER_ADMIN" });
    const member = await createPasswordUser({ role: "CLIENT" });
    await signIn(member.email);
    expect(await sessionCount(member.userId)).toBe(1);
    emailOff();

    const link = await createPasswordResetLink(await actorFor(superAdmin.userId), member.userId, "Asked through the contact form, confirmed by phone");
    const url = new URL(link.url);
    expect(url.pathname).toBe("/reset-password");
    const token = url.searchParams.get("token") ?? "";
    expect(token.length).toBeGreaterThanOrEqual(32);
    const lifetime = new Date(link.expiresAt).getTime() - Date.now();
    expect(lifetime).toBeGreaterThan(59 * 60 * 1000);
    expect(lifetime).toBeLessThanOrEqual(60 * 60 * 1000);

    const audit = await AuditLogModel.findOne({ action: "user.password_reset_link_created" }).lean();
    expect(audit?.targetUser?.toHexString()).toBe(member.userId);
    expect(audit?.metadata).toMatchObject({ reason: "Asked through the contact form, confirmed by phone" });
    expect(JSON.stringify(audit)).not.toContain(token);
    expect(await EmailOutboxModel.countDocuments()).toBe(0);

    const newPassword = "a brand new passphrase";
    requestFrom("203.0.113.72");
    expect(await resetPasswordAction({ token, password: newPassword, confirmPassword: newPassword })).toMatchObject({
      ok: true,
      data: { redirectTo: "/login?reset=success" },
    });
    expect(await sessionCount(member.userId)).toBe(0);
    expect(await resetPasswordAction({ token, password: newPassword, confirmPassword: newPassword })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });

    requestFrom("203.0.113.73");
    expect(await signInAction({ email: member.email, password: TEST_PASSWORD })).toMatchObject({ ok: false });
    expect(await signInAction({ email: member.email, password: newPassword })).toMatchObject({ ok: true });
  });

  it("are refused for your own account, staff accounts without manage_admins, inactive and sample accounts, and non-admins", async () => {
    const admin = await createPasswordUser({ role: "ADMIN" });
    const superAdmin = await createPasswordUser({ role: "SUPER_ADMIN" });
    const member = await createPasswordUser({ role: "FREELANCER" });
    const suspended = await createPasswordUser({ role: "CLIENT" });
    await UserModel.updateOne({ _id: suspended.userId }, { $set: { status: "SUSPENDED" } });
    const sample = await createPasswordUser({ role: "CLIENT", isDemo: true });
    const adminActor = await actorFor(admin.userId);
    const reason = "Asked through the contact form, confirmed by phone";

    expect(await catchError(createPasswordResetLink(adminActor, admin.userId, reason))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(createPasswordResetLink(adminActor, superAdmin.userId, reason))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(createPasswordResetLink(adminActor, suspended.userId, reason))).toBeInstanceOf(ConflictError);
    expect(await catchError(createPasswordResetLink(adminActor, sample.userId, reason))).toBeInstanceOf(Error);
    expect(await catchError(createPasswordResetLink(await actorFor(member.userId), suspended.userId, reason))).toBeInstanceOf(ForbiddenError);
    expect(await AuditLogModel.countDocuments({ action: "user.password_reset_link_created" })).toBe(0);

    // An admin can create one for a member account.
    await expect(createPasswordResetLink(adminActor, member.userId, reason)).resolves.toMatchObject({ url: expect.stringContaining("/reset-password?token=") });
  });
});
