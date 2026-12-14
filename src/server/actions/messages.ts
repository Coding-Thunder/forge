"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { markConversationReadSchema, sendMessageSchema, startConversationSchema } from "@/lib/validation/messages";
import { ForbiddenError } from "@/server/errors";
import { conversationHref, messagesPathFor } from "@/server/services/messaging/paths";
import { markConversationRead, sendMessage, startConversation } from "@/server/services/messaging/service";
import type { MessageDTO } from "@/server/services/messaging/types";
import { createAction } from "./_lib/action";

/**
 * Messaging actions (F6, docs/ARCHITECTURE.md §22). Membership is required
 * (Payment Shield, §18). Participation, the demo realm, attachment ownership
 * and the 30-messages-a-minute limit are checked in
 * `services/messaging/service.ts`.
 *
 * Sending and marking read do not revalidate pages: the open thread and the
 * conversation list poll `/api/conversations/**` every few seconds and
 * update in place, so a server re-render would only redo that work.
 */

export const startConversationAction = createAction({
  name: "messages.start_conversation",
  schema: startConversationSchema,
  roles: ["CLIENT", "FREELANCER"],
  permission: "message.use",
  requireVerifiedEmail: true,
  rateLimit: { limit: 30, windowSec: 600 },
  handler: async (input, { actor }): Promise<{ conversationId: string; href: Route }> => {
    const { conversationId } = await startConversation(actor, input);
    const href = conversationHref(actor.role, conversationId);
    const path = messagesPathFor(actor.role);
    if (!href || !path) throw new ForbiddenError("Only client and freelancer accounts can send messages.");
    revalidatePath(path);
    return { conversationId, href };
  },
});

export const sendMessageAction = createAction({
  name: "messages.send",
  schema: sendMessageSchema,
  roles: ["CLIENT", "FREELANCER"],
  permission: "message.use",
  requireVerifiedEmail: true,
  handler: async (input, { actor }): Promise<MessageDTO> => sendMessage(actor, input),
});

export const markConversationReadAction = createAction({
  name: "messages.mark_read",
  schema: markConversationReadSchema,
  roles: ["CLIENT", "FREELANCER"],
  permission: "message.use",
  rateLimit: { limit: 120, windowSec: 60 },
  handler: async (input, { actor }): Promise<{ readAt: string; changed: boolean }> =>
    markConversationRead(actor, input.conversationId),
});
