import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { MESSAGE_KINDS, type MessageKind } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import {
  demoFields,
  fileRefSchema,
  registerModel,
  softDeleteFields,
  type DemoAttrs,
  type FileRefAttrs,
  type SoftDeleteAttrs,
  type TimestampAttrs,
} from "./_shared";
import { maxItems, optionalRef, requiredRef } from "./_fields";

/**
 * messages (demo-capable, soft-deleted). Owner: F6.
 *
 * `kind` USER messages have a `sender` and need text or an attachment;
 * `kind` SYSTEM messages (posted by FORGE through `postSystemMessage`) have
 * `sender: null`. Bodies are plain text, at most 5000 characters. Messages are
 * listed newest-first with cursor pagination.
 *
 * Referential policy: soft-deleted individually (`deletedAt`); attachments stay
 * private files readable only by the conversation's participants.
 */

export interface MessageAttrs extends DemoAttrs, SoftDeleteAttrs, TimestampAttrs {
  conversation: Types.ObjectId;
  kind: MessageKind;
  sender: Types.ObjectId | null;
  body: string;
  attachments: FileRefAttrs[];
}

export type MessageDocument = HydratedDocument<MessageAttrs>;

const L = LIMITS.message;

const messageSchema = new Schema<MessageAttrs>(
  {
    conversation: requiredRef("Conversation"),
    kind: { type: String, enum: MESSAGE_KINDS, default: "USER" },
    sender: optionalRef("User"),
    body: { type: String, default: "", maxlength: L.bodyMax },
    attachments: { type: [fileRefSchema], default: [], validate: maxItems(L.attachmentsMax) },
    ...demoFields,
    ...softDeleteFields,
  },
  { collection: "messages", timestamps: true },
);

messageSchema.pre("validate", function checkSenderAndContent() {
  if (this.kind === "USER" && !this.sender) {
    this.invalidate("sender", "A user message needs a sender.", this.sender);
  }
  if (this.kind === "USER" && this.body.trim() === "" && this.attachments.length === 0) {
    this.invalidate("body", "A message needs text or an attachment.", this.body);
  }
});

messageSchema.index({ conversation: 1, createdAt: -1 });

export const MessageModel = registerModel<MessageAttrs>("Message", messageSchema);
