"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { objectIdSchema } from "@/lib/validation/common";
import { markNotificationsRead } from "@/server/notifications";
import { createAction } from "./_lib/action";

/**
 * Notification actions (docs/ARCHITECTURE.md §19). Only the signed-in user's
 * own notifications change; during a support view `requireActor()` rejects
 * both actions, so nothing is marked read on someone else's behalf.
 */

const NOTIFICATION_PAGES = ["/dashboard/notifications", "/client/notifications"] as const;

function revalidateNotificationPages(): void {
  for (const path of NOTIFICATION_PAGES) revalidatePath(path);
}

export const markNotificationsReadAction = createAction({
  name: "notifications.mark_read",
  schema: z.object({
    ids: z.array(objectIdSchema).min(1, "Choose at least one notification.").max(100, "Choose at most 100 notifications."),
  }),
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: { limit: 120, windowSec: 60 },
  handler: async (input, { actor }): Promise<{ updated: number }> => {
    const updated = await markNotificationsRead(actor, input.ids);
    revalidateNotificationPages();
    return { updated };
  },
});

export const markAllNotificationsReadAction = createAction({
  name: "notifications.mark_all_read",
  schema: z.object({}),
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: { limit: 30, windowSec: 60 },
  handler: async (_input, { actor }): Promise<{ updated: number }> => {
    const updated = await markNotificationsRead(actor, "all");
    revalidateNotificationPages();
    return { updated };
  },
});
