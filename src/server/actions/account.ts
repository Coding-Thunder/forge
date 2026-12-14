"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { isAPIError } from "better-auth/api";
import {
  checkUsernameSchema,
  deactivateAccountSchema,
  notificationPrefsSchema,
  updateAccountSchema,
} from "@/lib/validation/account";
import { getAuth } from "@/server/auth/auth";
import { asRoute } from "@/server/auth/redirects";
import { deactivateAccount, updateAccountBasics, updateNotificationPrefs } from "@/server/services/profile/account";
import { checkUsernameAvailability } from "@/server/services/profile/username";
import { createAction } from "./_lib/action";

/**
 * Account settings actions (F3). Membership-exempt (§18). The password
 * change is A2's `changePasswordAction`.
 */

function refreshSettings(): void {
  revalidatePath("/dashboard/settings");
  revalidatePath("/client/settings");
}

/** Live username check (onboarding step 3 and settings). Reads only. */
export const checkUsernameAction = createAction({
  name: "account.check_username",
  schema: checkUsernameSchema,
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: { limit: 120, windowSec: 600 },
  handler: async (input, { actor }) => checkUsernameAvailability(actor, input.username),
});

export const updateAccountAction = createAction({
  name: "account.update",
  schema: updateAccountSchema,
  roles: ["FREELANCER", "CLIENT"],
  membership: "exempt",
  rateLimit: { limit: 30, windowSec: 600 },
  successMessage: "Account details saved",
  handler: async (input, { actor }) => {
    const result = await updateAccountBasics(actor, input);
    refreshSettings();
    revalidatePath("/", "layout");
    return result;
  },
});

export const updateNotificationPrefsAction = createAction({
  name: "account.update_notifications",
  schema: notificationPrefsSchema,
  roles: ["FREELANCER", "CLIENT"],
  membership: "exempt",
  rateLimit: { limit: 60, windowSec: 600 },
  successMessage: "Email preferences saved",
  handler: async (input, { actor }) => {
    const result = await updateNotificationPrefs(actor, input);
    refreshSettings();
    return result;
  },
});

/** Deactivates the account, then signs this browser out (every other session is already revoked). */
export const deactivateAccountAction = createAction({
  name: "account.deactivate",
  schema: deactivateAccountSchema,
  roles: ["FREELANCER", "CLIENT"],
  membership: "exempt",
  rateLimit: { limit: 5, windowSec: 3600 },
  successMessage: "Your account is deactivated",
  handler: async (input, { actor }): Promise<{ redirectTo: Route }> => {
    await deactivateAccount(actor, input);
    try {
      await (await getAuth()).api.signOut({ headers: new Headers(await headers()) });
    } catch (error) {
      // The session was revoked with the others; only the cookie was left to clear.
      if (!isAPIError(error)) throw error;
    }
    revalidatePath("/", "layout");
    return { redirectTo: asRoute("/") };
  },
});
