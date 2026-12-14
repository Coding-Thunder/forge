"use server";

import type { Route } from "next";
import { z } from "zod";
import { startSupportViewSchema } from "@/lib/validation/auth";
import { asRoute, homePathForRole } from "@/server/auth/redirects";
import { endSupportViewSession, startSupportView } from "@/server/auth/support-view";
import { createAction, createPublicAction } from "./_lib/action";

/**
 * Support view actions (docs/ARCHITECTURE.md §13). Starting needs an admin
 * with `support.view`; ending works without `requireActor` (which rejects
 * every mutation during a support view) because it only ends the admin's own
 * session, identified by the signed cookie.
 */

export const startSupportViewAction = createAction({
  name: "support_view.start",
  schema: startSupportViewSchema,
  permission: "support.view",
  rateLimit: { limit: 20, windowSec: 3600 },
  handler: async (input, { actor }): Promise<{ redirectTo: Route }> => startSupportView(actor, input.userId, input.reason),
});

export const endSupportViewAction = createPublicAction({
  name: "support_view.end",
  schema: z.object({}),
  rateLimit: { limit: 30, windowSec: 60 },
  handler: async (_input, { viewer }): Promise<{ redirectTo: Route }> => {
    const ended = await endSupportViewSession("ENDED");
    if (ended) return { redirectTo: asRoute(`/admin/users/${ended.targetUserId}`) };
    if (viewer?.supportView) return { redirectTo: asRoute("/admin") };
    return { redirectTo: viewer ? homePathForRole(viewer.role) : asRoute("/") };
  },
});
