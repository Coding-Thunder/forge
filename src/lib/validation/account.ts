import { z } from "zod";
import { USERNAME_MAX_LENGTH } from "@/lib/domain/reserved-usernames";
import { usernameSchema } from "@/lib/validation/common";
import { fullNameSchema } from "@/lib/validation/profile";

/**
 * Account settings schemas (F3): name and username, the username availability
 * check, notification preferences and self-service deactivation. Isomorphic.
 * The avatar uses `pictureFileSchema` from ./profile; the password change uses
 * A2's `changePasswordSchema` (./auth).
 */

export const updateAccountSchema = z.object({
  fullName: fullNameSchema,
  username: usernameSchema,
});
export type UpdateAccountInput = z.input<typeof updateAccountSchema>;
export type UpdateAccount = z.output<typeof updateAccountSchema>;

/** Lenient on purpose: the check reports format problems as a status instead of failing. */
export const checkUsernameSchema = z.object({
  username: z.string().trim().toLowerCase().max(USERNAME_MAX_LENGTH * 2, "This username is too long."),
});
export type CheckUsernameInput = z.input<typeof checkUsernameSchema>;

export const USERNAME_STATUSES = ["available", "current", "taken", "reserved", "invalid"] as const;
export type UsernameStatus = (typeof USERNAME_STATUSES)[number];

export interface UsernameCheckResult {
  username: string;
  status: UsernameStatus;
  /** Shown under the field. */
  message: string;
}

export const notificationPrefsSchema = z.object({
  emailMessages: z.boolean(),
  emailProposals: z.boolean(),
  emailContracts: z.boolean(),
  emailMarketing: z.boolean(),
});
export type NotificationPrefsInput = z.input<typeof notificationPrefsSchema>;

/** The person types their username to confirm. */
export const deactivateAccountSchema = z.object({
  confirmUsername: z.string().trim().toLowerCase().min(1, "Type your username to confirm.").max(USERNAME_MAX_LENGTH * 2),
});
export type DeactivateAccountInput = z.input<typeof deactivateAccountSchema>;
