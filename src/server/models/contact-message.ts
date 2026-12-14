import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { CONTACT_STATUSES, CONTACT_TOPICS, type ContactStatus, type ContactTopic } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { registerModel, type TimestampAttrs } from "./_shared";
import { optionalRef } from "./_fields";

/**
 * contactMessages: submissions of the public contact form (not demo data).
 * Owner: F1 (form), F8 (handling). `ip` is kept for abuse handling only;
 * `user` links the sender's account when they were signed in.
 *
 * Referential policy: kept until an admin deletes it.
 */

export interface ContactMessageAttrs extends TimestampAttrs {
  name: string;
  email: string;
  topic: ContactTopic;
  message: string;
  status: ContactStatus;
  handledBy?: Types.ObjectId | null;
  /** The signed-in account that sent the message, when there was one. */
  user?: Types.ObjectId | null;
  ip?: string | null;
}

export type ContactMessageDocument = HydratedDocument<ContactMessageAttrs>;

const L = LIMITS.contact;

const contactMessageSchema = new Schema<ContactMessageAttrs>(
  {
    name: { type: String, required: true, trim: true, maxlength: L.nameMax },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: LIMITS.email.max },
    topic: { type: String, enum: CONTACT_TOPICS, required: true },
    message: { type: String, required: true, trim: true, maxlength: L.messageMax },
    status: { type: String, enum: CONTACT_STATUSES, default: "NEW" },
    handledBy: optionalRef("User"),
    user: optionalRef("User"),
    ip: { type: String, default: null, maxlength: L.ipMax },
  },
  { collection: "contactMessages", timestamps: true },
);

contactMessageSchema.index({ status: 1, createdAt: -1 });

export const ContactMessageModel = registerModel<ContactMessageAttrs>("ContactMessage", contactMessageSchema);
