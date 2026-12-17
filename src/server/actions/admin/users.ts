"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminReasonSchema, changeUserRoleSchema, userStatusActionSchema, type UserStatusAction } from "@/lib/validation/admin";
import { grantComplimentarySchema, revokeMembershipSchema } from "@/lib/validation/billing";
import { objectIdSchema } from "@/lib/validation/common";
import { createAction } from "@/server/actions/_lib/action";
import { grantComplimentaryMembership, revokeMembership } from "@/server/services/billing/membership";
import {
  changeUserRole,
  changeUserStatus,
  createPasswordResetLink,
  signOutUserEverywhere,
  type PasswordResetLinkDTO,
} from "@/server/services/admin/users";

/**
 * Admin user actions (F8). Permissions are checked again in the services;
 * membership grants and revocations call F7's membership service.
 */

function revalidateUser(userId: string): void {
  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${userId}`);
}

const STATUS_MESSAGES: Record<UserStatusAction, string> = {
  SUSPEND: "Account suspended. The person was signed out and their open jobs are paused.",
  BAN: "Account banned. The person was signed out and their listings are closed.",
  REACTIVATE: "Account reactivated.",
};

/** Sample accounts (§17) are hidden or shown again; nobody is signed out or told. */
const SAMPLE_STATUS_MESSAGES: Record<UserStatusAction, string> = {
  SUSPEND: "Sample account suspended. It no longer appears in the marketplace and its open jobs are paused.",
  BAN: "Sample account banned. It no longer appears in the marketplace and its listings are closed.",
  REACTIVATE: "Sample account reactivated.",
};

interface StatusChangeData {
  action: UserStatusAction;
  isDemo: boolean;
}

export const changeUserStatusAction = createAction({
  name: "admin.change_user_status",
  schema: userStatusActionSchema,
  permission: "admin.users.manage",
  rateLimit: { limit: 60, windowSec: 600 },
  successMessage: (data: StatusChangeData) => (data.isDemo ? SAMPLE_STATUS_MESSAGES : STATUS_MESSAGES)[data.action],
  handler: async (input, { actor }): Promise<StatusChangeData> => {
    const { isDemo } = await changeUserStatus(actor, input);
    revalidateUser(input.userId);
    revalidatePath("/admin");
    return { action: input.action, isDemo };
  },
});

export const changeUserRoleAction = createAction({
  name: "admin.change_user_role",
  schema: changeUserRoleSchema,
  permission: "admin.users.manage_admins",
  rateLimit: { limit: 30, windowSec: 600 },
  successMessage: "Role changed.",
  handler: async (input, { actor }) => {
    const result = await changeUserRole(actor, input);
    revalidateUser(input.userId);
    return result;
  },
});

export const signOutUserAction = createAction({
  name: "admin.sign_out_user",
  schema: z.object({ userId: objectIdSchema, reason: adminReasonSchema }),
  permission: "admin.users.manage",
  rateLimit: { limit: 30, windowSec: 600 },
  successMessage: "Signed out of every device.",
  handler: async (input, { actor }): Promise<{ signedOut: true }> => {
    await signOutUserEverywhere(actor, input.userId, input.reason);
    revalidateUser(input.userId);
    return { signedOut: true };
  },
});

/** A one-time password reset link for the account's owner (§19). Not revalidated: the dialog shows the link once. */
export const createPasswordResetLinkAction = createAction({
  name: "admin.create_password_reset_link",
  schema: z.object({ userId: objectIdSchema, reason: adminReasonSchema }),
  permission: "admin.users.manage",
  rateLimit: { limit: 20, windowSec: 600 },
  successMessage: "Reset link created. Copy it now: it is shown once.",
  handler: async (input, { actor }): Promise<PasswordResetLinkDTO> => createPasswordResetLink(actor, input.userId, input.reason),
});

export const grantMembershipAction = createAction({
  name: "admin.grant_membership",
  schema: grantComplimentarySchema,
  roles: ["SUPER_ADMIN"],
  rateLimit: { limit: 30, windowSec: 600 },
  successMessage: "Complimentary membership granted.",
  handler: async (input, { actor }): Promise<{ granted: true }> => {
    await grantComplimentaryMembership(actor, input.userId, { months: input.months, reason: input.reason });
    revalidateUser(input.userId);
    revalidatePath("/admin/subscriptions");
    return { granted: true };
  },
});

export const revokeMembershipAction = createAction({
  name: "admin.revoke_membership",
  schema: revokeMembershipSchema,
  roles: ["SUPER_ADMIN"],
  rateLimit: { limit: 30, windowSec: 600 },
  successMessage: "Membership revoked.",
  handler: async (input, { actor }): Promise<{ revoked: true }> => {
    await revokeMembership(actor, input.userId, { reason: input.reason });
    revalidateUser(input.userId);
    revalidatePath("/admin/subscriptions");
    return { revoked: true };
  },
});
