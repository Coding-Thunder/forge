"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminReasonSchema, changeUserRoleSchema, userStatusActionSchema } from "@/lib/validation/admin";
import { grantComplimentarySchema, revokeMembershipSchema } from "@/lib/validation/billing";
import { objectIdSchema } from "@/lib/validation/common";
import { createAction } from "@/server/actions/_lib/action";
import { grantComplimentaryMembership, revokeMembership } from "@/server/services/billing/membership";
import { changeUserRole, changeUserStatus, signOutUserEverywhere } from "@/server/services/admin/users";

/**
 * Admin user actions (F8). Permissions are checked again in the services;
 * membership grants and revocations call F7's membership service.
 */

function revalidateUser(userId: string): void {
  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${userId}`);
}

const STATUS_MESSAGES = {
  SUSPEND: "Account suspended. The person was signed out and their open jobs are paused.",
  BAN: "Account banned. The person was signed out and their listings are closed.",
  REACTIVATE: "Account reactivated.",
} as const;

export const changeUserStatusAction = createAction({
  name: "admin.change_user_status",
  schema: userStatusActionSchema,
  permission: "admin.users.manage",
  rateLimit: { limit: 60, windowSec: 600 },
  successMessage: (data: { action: keyof typeof STATUS_MESSAGES }) => STATUS_MESSAGES[data.action],
  handler: async (input, { actor }): Promise<{ action: keyof typeof STATUS_MESSAGES }> => {
    await changeUserStatus(actor, input);
    revalidateUser(input.userId);
    revalidatePath("/admin");
    return { action: input.action };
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
