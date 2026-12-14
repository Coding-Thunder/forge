import "server-only";
import { Types } from "mongoose";
import { LIMITS } from "@/lib/domain/limits";
import { isObjectIdString } from "@/server/db/dto";
import type { ConversationContextRefs } from "./types";

/**
 * Pure helpers of the messaging service: the unique conversation key, message
 * cursors, previews and body normalisation. No database access.
 */

const PREVIEW_MAX = LIMITS.conversation.previewMax;
const BODY_MAX = LIMITS.message.bodyMax;

/**
 * The record that identifies a conversation's context: the proposal, the
 * contract, or the job of an invitation. Direct messages have none, so two
 * people share exactly one direct conversation.
 */
export function contextRefOf(context: ConversationContextRefs): string | null {
  switch (context.type) {
    case "DIRECT":
      return null;
    case "PROPOSAL":
      return context.proposalId ?? null;
    case "CONTRACT":
      return context.contractId ?? null;
    case "INVITATION":
      return context.jobId ?? null;
  }
}

/**
 * `participantKey` (§8): both user ids sorted and joined by ":", then the
 * context type and its record id, e.g. `<a>:<b>:PROPOSAL:<proposalId>`.
 * Unique in the collection, which makes `ensureConversation` idempotent.
 */
export function participantKeyFor(participantIds: readonly string[], context: ConversationContextRefs): string {
  const ids = participantIds.map((id) => id.toLowerCase()).sort();
  const ref = contextRefOf(context);
  return `${ids.join(":")}:${context.type}${ref ? `:${ref.toLowerCase()}` : ""}`;
}

/** Cuts text to `max` UTF-16 units (never splitting a surrogate pair), ending with "…" when cut. */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = text.slice(0, max - 1);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** Plain-text message body: unified line breaks, trimmed, no control characters other than tabs and line breaks. */
export function normalizeMessageBody(body: string): string {
  return body
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
}

/** A body that fits the model's limit (system messages written by other services are clipped rather than refused). */
export function clipMessageBody(body: string): string {
  return clipText(body, BODY_MAX);
}

/** The conversation list preview (≤ 140 characters): the text on one line, or what was attached. */
export function messagePreview(body: string, attachments: readonly { name: string }[] = []): string {
  const text = body.replace(/\s+/g, " ").trim();
  if (text) return clipText(text, PREVIEW_MAX);
  const [first] = attachments;
  if (attachments.length === 1 && first) return clipText(`Attachment: ${first.name}`, PREVIEW_MAX);
  if (attachments.length > 1) return `${attachments.length} attachments`;
  return "";
}

export interface MessageCursor {
  createdAt: Date;
  id: Types.ObjectId;
}

/** Opaque cursor for "messages older than this one" (creation time plus id, so equal times never skip or repeat). */
export function encodeMessageCursor(createdAt: Date, id: Types.ObjectId | string): string {
  const hex = typeof id === "string" ? id : id.toHexString();
  return Buffer.from(`${createdAt.getTime()}.${hex}`, "utf8").toString("base64url");
}

/** The cursor's position, or null when it was not produced by `encodeMessageCursor`. */
export function decodeMessageCursor(cursor: string): MessageCursor | null {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(cursor)) return null;
  const decoded = Buffer.from(cursor, "base64url").toString("utf8");
  const match = /^(\d{1,15})\.([a-f0-9]{24})$/.exec(decoded);
  if (!match?.[1] || !match[2] || !isObjectIdString(match[2])) return null;
  const createdAt = new Date(Number(match[1]));
  if (Number.isNaN(createdAt.getTime())) return null;
  return { createdAt, id: new Types.ObjectId(match[2]) };
}
