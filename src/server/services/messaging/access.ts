import "server-only";
import type { ClientSession, Types } from "mongoose";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import { EmailNotVerifiedError, ForbiddenError, NotFoundError, ReadOnlyError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { ConversationModel, type ConversationAttrs } from "@/server/models/conversation";

/**
 * Who may read and write a conversation (docs/ARCHITECTURE.md §11, §13):
 * only its two participants, and during a support view only the viewed
 * user's conversations, with message content limited to Super Admins.
 */

export type LeanConversation = ConversationAttrs & { _id: Types.ObjectId };

export const CONVERSATION_NOT_FOUND = "Conversation not found.";
/** Shown instead of message content in a support view without Super Admin access (§13). */
export const SUPPORT_CONTENT_NOTICE =
  "Message content is visible only to Super Admins during a support view. You can see who this member talks to and when.";

/** The audit action recorded the first time a support view opens a conversation (§13). */
export const SUPPORT_CONVERSATION_VIEWED = "support_view.conversation_viewed";

/** Roles that use messaging; admins never start or join conversations here. */
export function isMessagingRole(role: Viewer["role"]): role is "CLIENT" | "FREELANCER" {
  return role === "CLIENT" || role === "FREELANCER";
}

/**
 * The checks every messaging mutation repeats in the service, whatever the
 * entry point: not a support view, a member role with `message.use`, and a
 * verified email address (messaging is an interaction with another user, §10).
 */
export function assertCanMessage(actor: Actor): void {
  if (actor.supportView) throw new ReadOnlyError();
  if (!isMessagingRole(actor.role) || !can(actor.role, "message.use")) {
    throw new ForbiddenError("Only client and freelancer accounts can send messages.");
  }
  if (!actor.emailVerified) throw new EmailNotVerifiedError("Verify your email address to send messages.");
}

/**
 * The conversation if `userId` is one of its participants. Missing and
 * "not yours" give the same 404, so ids cannot be probed.
 */
export async function loadParticipantConversation(
  userId: string,
  conversationId: string,
  session: ClientSession | null = null,
): Promise<LeanConversation> {
  if (!isObjectIdString(conversationId) || !isObjectIdString(userId)) throw new NotFoundError(CONVERSATION_NOT_FOUND);
  await connectDB();
  const conversation = await ConversationModel.findOne({ _id: toObjectId(conversationId), participants: toObjectId(userId) })
    .session(session)
    .lean<LeanConversation>();
  if (!conversation) throw new NotFoundError(CONVERSATION_NOT_FOUND);
  return conversation;
}

/** The participant who is not `userId`. */
export function otherParticipantOf(conversation: Pick<LeanConversation, "participants">, userId: string): Types.ObjectId {
  const other = conversation.participants.find((participant) => participant.toHexString() !== userId);
  if (!other) throw new NotFoundError(CONVERSATION_NOT_FOUND);
  return other;
}

/** Whether the viewer may see message text and attachments: always, except in a support view without Super Admin access. */
export function canSeeMessageContent(viewer: Viewer): boolean {
  return !viewer.supportView || viewer.supportView.canViewMessages;
}

/**
 * Support view (§13): every time the admin opens a conversation it is
 * audited as `support_view.conversation_viewed` (`opened: true`, from
 * getConversation). Message reads (the open thread polls every few seconds,
 * or the API called directly) add an entry only when this support session
 * has none for the conversation yet. The entry is written before any
 * content is returned; if it cannot be written, nothing is shown.
 */
export async function recordSupportConversationView(
  viewer: Viewer,
  conversationId: string,
  options: { opened: boolean },
): Promise<void> {
  const support = viewer.supportView;
  if (!support) return;
  await connectDB();
  if (!options.opened && isObjectIdString(support.sessionId)) {
    const alreadyRecorded = await AuditLogModel.exists({
      action: SUPPORT_CONVERSATION_VIEWED,
      targetId: conversationId,
      supportSession: toObjectId(support.sessionId),
    });
    if (alreadyRecorded) return;
  }
  await recordAudit({
    actor: viewer,
    action: SUPPORT_CONVERSATION_VIEWED,
    targetType: "conversation",
    targetId: conversationId,
    targetUserId: viewer.id,
    metadata: { contentVisible: support.canViewMessages },
  });
}
