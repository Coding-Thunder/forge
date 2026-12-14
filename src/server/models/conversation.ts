import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { CONVERSATION_CONTEXT_TYPES, type ConversationContextType } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";
import { optionalRef, requiredRef, wholeNumber } from "./_fields";

/**
 * conversations (demo-capable): exactly two participants. Owner: F6.
 *
 * `participantKey` = the two user ids sorted and joined by ":" plus the
 * context key; it is unique, so `ensureConversation()` can upsert safely.
 * `lastMessage.body` is a preview of at most 140 characters (`sender` is null
 * for system messages). `reads` and `unread` hold one entry per participant.
 *
 * Referential policy: kept while either participant exists; messages are
 * soft-deleted individually.
 */

export interface ConversationContext {
  type: ConversationContextType;
  job?: Types.ObjectId | null;
  proposal?: Types.ObjectId | null;
  contract?: Types.ObjectId | null;
}

export interface ConversationLastMessage {
  body: string;
  sender: Types.ObjectId | null;
  at: Date;
}

export interface ConversationRead {
  user: Types.ObjectId;
  lastReadAt: Date;
}

export interface ConversationUnread {
  user: Types.ObjectId;
  count: number;
}

export interface ConversationAttrs extends DemoAttrs, TimestampAttrs {
  participants: Types.ObjectId[];
  participantKey: string;
  context: ConversationContext;
  lastMessage?: ConversationLastMessage | null;
  lastMessageAt: Date;
  reads: ConversationRead[];
  unread: ConversationUnread[];
}

export type ConversationDocument = HydratedDocument<ConversationAttrs>;

const L = LIMITS.conversation;

const lastMessageSchema = new Schema<ConversationLastMessage>(
  {
    body: { type: String, default: "", maxlength: L.previewMax },
    sender: optionalRef("User"),
    at: { type: Date, required: true },
  },
  { _id: false },
);

const readSchema = new Schema<ConversationRead>(
  {
    user: requiredRef("User"),
    lastReadAt: { type: Date, required: true },
  },
  { _id: false },
);

const unreadSchema = new Schema<ConversationUnread>(
  {
    user: requiredRef("User"),
    count: { type: Number, default: 0, min: 0, validate: wholeNumber },
  },
  { _id: false },
);

const conversationSchema = new Schema<ConversationAttrs>(
  {
    participants: {
      type: [{ type: Schema.Types.ObjectId, ref: "User" }],
      validate: {
        validator: (value: unknown) =>
          Array.isArray(value) && value.length === L.participants && String(value[0]) !== String(value[1]),
        message: "A conversation needs exactly two different participants",
      },
    },
    participantKey: { type: String, required: true, trim: true, maxlength: L.participantKeyMax },
    context: {
      type: { type: String, enum: CONVERSATION_CONTEXT_TYPES, required: true },
      job: optionalRef("Job"),
      proposal: optionalRef("Proposal"),
      contract: optionalRef("Contract"),
    },
    lastMessage: { type: lastMessageSchema, default: null },
    lastMessageAt: { type: Date, required: true, default: Date.now },
    reads: { type: [readSchema], default: [] },
    unread: { type: [unreadSchema], default: [] },
    ...demoFields,
  },
  { collection: "conversations", timestamps: true },
);

conversationSchema.index({ participantKey: 1 }, { unique: true });
conversationSchema.index({ participants: 1, lastMessageAt: -1 });

export const ConversationModel = registerModel<ConversationAttrs>("Conversation", conversationSchema);
