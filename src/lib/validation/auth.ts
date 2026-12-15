import { z } from "zod";
import { LIMITS } from "@/lib/domain/limits";
import { deliverableEmailSchema, emailSchema, objectIdSchema, trimmedString } from "@/lib/validation/common";

/**
 * Authentication form schemas, shared by the forms (React Hook Form +
 * zodResolver) and the server actions in src/server/actions/auth.ts.
 * Isomorphic: safe to import from client components.
 */

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** A new password: 10 to 128 characters, not only spaces. */
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters.`)
  .refine((value) => value.trim().length > 0, "The password cannot be only spaces.");

/** An existing password as typed (length is only bounded, never checked against the current rules). */
const currentPasswordSchema = z
  .string()
  .min(1, "Enter your password.")
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters.`);

/** Optional `next` path carried through sign-in (validated again on the server with safeNextPath). */
const nextPathSchema = z
  .string()
  .max(LIMITS.url.max)
  .nullish()
  .transform((value) => value || null);

export const signInSchema = z.object({
  email: emailSchema,
  password: currentPasswordSchema,
  next: nextPathSchema,
});
export type SignInInput = z.input<typeof signInSchema>;

export const signUpSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Enter your full name.")
      .max(LIMITS.personName.max, `Use at most ${LIMITS.personName.max} characters.`),
    email: deliverableEmailSchema,
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, "Type the password again."),
    acceptTerms: z.boolean().refine((value) => value, "Accept the terms and the privacy policy to continue."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  });
export type SignUpInput = z.input<typeof signUpSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.input<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(1, "This reset link is incomplete. Request a new one.").max(256, "This reset link is invalid."),
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, "Type the password again."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  });
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: currentPasswordSchema,
    newPassword: newPasswordSchema,
    confirmPassword: z.string().min(1, "Type the new password again."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ["newPassword"],
    message: "Choose a password that is different from your current one.",
  });
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;

/** Signed in: no input needed. Signed out (verify-email page): the address to send the link to. */
export const resendVerificationSchema = z.object({
  email: emailSchema.optional(),
});
export type ResendVerificationInput = z.input<typeof resendVerificationSchema>;

export const SUPPORT_REASON_MIN_LENGTH = 10;
export const SUPPORT_REASON_MAX_LENGTH = 500;

/** Admin support view (docs/ARCHITECTURE.md §13): the account to view and why (shown in the banner and the audit log). */
export const startSupportViewSchema = z.object({
  userId: objectIdSchema,
  reason: trimmedString(SUPPORT_REASON_MIN_LENGTH, SUPPORT_REASON_MAX_LENGTH),
});
export type StartSupportViewInput = z.input<typeof startSupportViewSchema>;
