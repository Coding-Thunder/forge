"use server";

import type { Route } from "next";
import { headers } from "next/headers";
import { isAPIError } from "better-auth/api";
import { z } from "zod";
import { isEmailDeliveryEnabled } from "@/lib/env";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
} from "@/lib/validation/auth";
import { recordAudit, recordAuditBestEffort } from "@/server/audit";
import { getAuth, RESET_PASSWORD_PAGE_PATH, signInBlockMessage, VERIFY_EMAIL_CALLBACK_PATH } from "@/server/auth/auth";
import { asRoute, postAuthRedirect } from "@/server/auth/redirects";
import { isOnboardingComplete, loadViewerUser } from "@/server/auth/session-user";
import { endSupportViewSession } from "@/server/auth/support-view";
import { getMembership } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { ConflictError, DemoRestrictedError, ForbiddenError, ReadOnlyError, UnauthenticatedError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { UserModel } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { assertRateLimit } from "@/server/security/rate-limit";
import { getPlatformSettings } from "@/server/services/settings";
import { createAction, createPublicAction } from "./_lib/action";

/**
 * Authentication server actions (docs/ARCHITECTURE.md §10). They call Better
 * Auth's server API with the incoming request headers, so the session cookie
 * is read and written by Better Auth (`nextCookies` plugin).
 *
 * Each returns `ActionResult<{ redirectTo }>` (or a message) instead of
 * calling `redirect()`, so the form can show a toast and navigate.
 */

const GENERIC_RESET_MESSAGE = "If an account exists for that email, we have sent a link to reset the password. It expires in 1 hour.";
const GENERIC_VERIFY_MESSAGE = "If that account still needs verifying, we have sent a new verification link.";
/** EMAIL_TRANSPORT=none (§19): no link is created, and nothing claims an email was sent. */
const NO_EMAIL_RESET_MESSAGE =
  "FORGE doesn't send email yet, so passwords are reset by the FORGE team. Send us a message from the contact page with the email address on your account, and we'll give you a one-time reset link.";
const NO_EMAIL_VERIFY_MESSAGE = "FORGE doesn't send email yet, so there is no verification link to send. Your account works without one.";
/** Minimum duration of the reset request, so response time does not reveal whether an email exists. */
const RESET_REQUEST_MIN_MS = 700;

function errorCode(error: unknown): string | null {
  if (!isAPIError(error)) return null;
  const code = error.body?.code;
  return typeof code === "string" ? code : null;
}

async function requestHeaders(): Promise<Headers> {
  return new Headers(await headers());
}

async function withMinimumDuration<T>(minimumMs: number, task: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    return await task();
  } finally {
    const remaining = minimumMs - (Date.now() - started);
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

async function findUserIdByEmail(email: string): Promise<string | null> {
  await connectDB();
  const user = await UserModel.findOne({ email }).select({ _id: 1 }).lean();
  return user ? user._id.toHexString() : null;
}

// Sign in ------------------------------------------------------------------------

export const signInAction = createPublicAction({
  name: "auth.sign_in",
  schema: signInSchema,
  rateLimit: { limit: 10, windowSec: 300 },
  handler: async (input): Promise<{ redirectTo: Route }> => {
    await assertRateLimit(`auth.sign_in:email:${input.email}`, { limit: 8, windowSec: 900 });
    let userId: string;
    try {
      const result = await (await getAuth()).api.signInEmail({
        body: { email: input.email, password: input.password, rememberMe: true },
        headers: await requestHeaders(),
      });
      userId = result.user.id;
    } catch (error) {
      const code = errorCode(error);
      if (!code) throw error;
      await recordAuditBestEffort({
        actor: null,
        action: "auth.sign_in_failed",
        targetType: "user",
        targetUserId: (await findUserIdByEmail(input.email)) ?? undefined,
        metadata: { email: input.email, reason: code },
      });
      const blocked = signInBlockMessage(code);
      if (blocked) throw new ForbiddenError(blocked);
      if (code === "INVALID_EMAIL_OR_PASSWORD") throw new UnauthenticatedError("The email or password is incorrect.");
      logger.warn("auth.sign_in_rejected", { code });
      throw new UnauthenticatedError("We could not sign you in. Try again.");
    }

    const user = await loadViewerUser(userId);
    if (!user) throw new UnauthenticatedError("We could not sign you in. Try again.");
    const role = user.role ?? null;
    const membership = await getMembership({ id: userId, role, isDemo: Boolean(user.isDemo) });
    return { redirectTo: postAuthRedirect({ role, onboardingComplete: isOnboardingComplete(user), membership }, input.next) };
  },
});

// Sign up ------------------------------------------------------------------------

export const signUpAction = createPublicAction({
  name: "auth.sign_up",
  schema: signUpSchema,
  rateLimit: { limit: 5, windowSec: 3600 },
  handler: async (input): Promise<{ redirectTo: Route }> => {
    const settings = await getPlatformSettings();
    if (!settings.features.registrationsOpen) {
      throw new ForbiddenError("New registrations are paused right now. Please try again later.");
    }
    let userId: string;
    try {
      const result = await (await getAuth()).api.signUpEmail({
        body: { name: input.fullName, email: input.email, password: input.password, callbackURL: VERIFY_EMAIL_CALLBACK_PATH },
        headers: await requestHeaders(),
      });
      userId = result.user.id;
    } catch (error) {
      const code = errorCode(error);
      if (code === "USER_ALREADY_EXISTS" || code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") {
        throw new ValidationError("An account with this email already exists.", {
          email: ["An account with this email already exists. Sign in or reset your password."],
        });
      }
      if (code === "PASSWORD_TOO_SHORT" || code === "PASSWORD_TOO_LONG" || code === "INVALID_PASSWORD") {
        throw new ValidationError(undefined, { password: ["Use 10 to 128 characters."] });
      }
      if (code === "INVALID_EMAIL") throw new ValidationError(undefined, { email: ["Enter a valid email address."] });
      throw error;
    }

    await recordAudit({
      actor: { id: userId, role: null },
      action: "auth.signed_up",
      targetType: "user",
      targetId: userId,
      targetUserId: userId,
      metadata: { acceptedTerms: input.acceptTerms },
    });
    return { redirectTo: asRoute("/onboarding") };
  },
});

// Sign out -----------------------------------------------------------------------

export const signOutAction = createPublicAction({
  name: "auth.sign_out",
  schema: z.object({}),
  rateLimit: { limit: 30, windowSec: 60 },
  handler: async (): Promise<{ redirectTo: Route }> => {
    await endSupportViewSession("SIGNED_OUT");
    try {
      await (await getAuth()).api.signOut({ headers: await requestHeaders() });
    } catch (error) {
      // Already signed out (no or expired session): nothing left to do.
      if (!isAPIError(error)) throw error;
    }
    return { redirectTo: asRoute("/") };
  },
});

// Password reset -------------------------------------------------------------------

export const requestPasswordResetAction = createPublicAction({
  name: "auth.request_password_reset",
  schema: forgotPasswordSchema,
  rateLimit: { limit: 5, windowSec: 3600 },
  successMessage: GENERIC_RESET_MESSAGE,
  handler: async (input): Promise<{ sent: true }> => {
    if (!isEmailDeliveryEnabled()) throw new ConflictError(NO_EMAIL_RESET_MESSAGE);
    await assertRateLimit(`auth.password_reset:email:${input.email}`, { limit: 3, windowSec: 3600 });
    await withMinimumDuration(RESET_REQUEST_MIN_MS, async () => {
      await (await getAuth()).api.requestPasswordReset({
        body: { email: input.email, redirectTo: RESET_PASSWORD_PAGE_PATH },
        headers: await requestHeaders(),
      });
      const userId = await findUserIdByEmail(input.email);
      if (userId) {
        await recordAuditBestEffort({
          actor: null,
          action: "auth.password_reset_requested",
          targetType: "user",
          targetId: userId,
          targetUserId: userId,
        });
      }
    });
    return { sent: true };
  },
});

export const resetPasswordAction = createPublicAction({
  name: "auth.reset_password",
  schema: resetPasswordSchema,
  rateLimit: { limit: 10, windowSec: 3600 },
  successMessage: "Your password has been changed. Sign in with your new password.",
  handler: async (input): Promise<{ redirectTo: Route }> => {
    try {
      await (await getAuth()).api.resetPassword({
        body: { newPassword: input.password, token: input.token },
        headers: await requestHeaders(),
      });
    } catch (error) {
      const code = errorCode(error);
      if (code === "INVALID_TOKEN" || code === "USER_NOT_FOUND") {
        throw new ValidationError("This reset link is invalid or has expired. Request a new one.", {
          token: ["This reset link is invalid or has expired. Request a new one."],
        });
      }
      if (code === "PASSWORD_TOO_SHORT" || code === "PASSWORD_TOO_LONG") {
        throw new ValidationError(undefined, { password: ["Use 10 to 128 characters."] });
      }
      throw error;
    }
    return { redirectTo: asRoute("/login?reset=success") };
  },
});

// Email verification ---------------------------------------------------------------

export const resendVerificationAction = createPublicAction({
  name: "auth.resend_verification",
  schema: resendVerificationSchema,
  rateLimit: { limit: 5, windowSec: 900 },
  successMessage: GENERIC_VERIFY_MESSAGE,
  handler: async (input, { viewer }): Promise<{ sent: true }> => {
    if (viewer?.supportView) throw new ReadOnlyError();
    if (!isEmailDeliveryEnabled()) throw new ConflictError(NO_EMAIL_VERIFY_MESSAGE);
    if (viewer?.emailVerified) throw new ConflictError("Your email address is already verified.");
    const email = viewer?.email ?? input.email;
    if (!email) throw new ValidationError(undefined, { email: ["Enter the email address you signed up with."] });
    await assertRateLimit(`auth.resend_verification:email:${email}`, { limit: 3, windowSec: 3600 });
    try {
      await (await getAuth()).api.sendVerificationEmail({
        body: { email, callbackURL: VERIFY_EMAIL_CALLBACK_PATH },
        headers: await requestHeaders(),
      });
    } catch (error) {
      const code = errorCode(error);
      // Unknown or already verified addresses get the same answer as everyone else.
      if (!code) throw error;
      logger.info("auth.resend_verification_skipped", { code });
    }
    return { sent: true };
  },
});

// Change password (signed in) ------------------------------------------------------

export const changePasswordAction = createAction({
  name: "auth.change_password",
  schema: changePasswordSchema,
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: { limit: 5, windowSec: 900 },
  successMessage: "Your password has been changed. Other devices have been signed out.",
  handler: async (input, { actor }): Promise<{ changed: true }> => {
    // Showcase (demo) accounts share one fixed password; changing it would lock other visitors out.
    if (actor.isDemo) {
      throw new DemoRestrictedError("This is a sample account that shows how FORGE works, so its password can't be changed.");
    }
    try {
      await (await getAuth()).api.changePassword({
        body: { currentPassword: input.currentPassword, newPassword: input.newPassword, revokeOtherSessions: true },
        headers: await requestHeaders(),
      });
    } catch (error) {
      const code = errorCode(error);
      if (code === "INVALID_PASSWORD") {
        throw new ValidationError(undefined, { currentPassword: ["Your current password is incorrect."] });
      }
      if (code === "CREDENTIAL_ACCOUNT_NOT_FOUND") {
        throw new ValidationError("This account does not have a password yet. Use \"Forgot password\" to set one.");
      }
      if (code === "PASSWORD_TOO_SHORT" || code === "PASSWORD_TOO_LONG") {
        throw new ValidationError(undefined, { newPassword: ["Use 10 to 128 characters."] });
      }
      throw error;
    }

    await recordAudit({
      actor,
      action: "auth.password_changed",
      targetType: "user",
      targetId: actor.id,
      targetUserId: actor.id,
      metadata: { otherSessionsRevoked: true },
    });
    await notify({
      userId: actor.id,
      type: "ACCOUNT_UPDATED",
      title: "Your password was changed",
      body: "The password for your FORGE account was just changed and your other devices were signed out. If this was not you, reset your password now and contact support.",
      link: "/forgot-password",
      email: { subject: "Your FORGE password was changed", category: "ACCOUNT" },
    });
    return { changed: true };
  },
});
