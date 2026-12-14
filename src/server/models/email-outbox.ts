import "server-only";
import { Schema, type HydratedDocument } from "mongoose";
import {
  EMAIL_CATEGORIES,
  EMAIL_STATUSES,
  EMAIL_TRANSPORTS,
  type EmailCategory,
  type EmailStatus,
  type EmailTransport,
} from "@/lib/domain/enums";
import { registerModel, type TimestampAttrs } from "./_shared";

/**
 * emailOutbox: one document per email attempt (docs/ARCHITECTURE.md §8, §19).
 *
 * - `outbox` transport (development): the email is stored here with its body
 *   and never leaves the machine; /dev/outbox shows it.
 * - `resend` / `smtp`: the body is kept only until delivery; in production
 *   it is removed once the attempt finishes.
 * - SKIPPED attempts (demo users, `.invalid` addresses) never store a body.
 *
 * Owner: A2 (auth and platform core).
 */

export interface EmailOutboxAttrs extends TimestampAttrs {
  to: string;
  subject: string;
  html: string;
  text: string;
  category: EmailCategory;
  transport: EmailTransport;
  status: EmailStatus;
  replyTo?: string | null;
  error?: string | null;
  providerMessageId?: string | null;
  skipReason?: string | null;
  attempts: number;
  sentAt?: Date | null;
}

export type EmailOutboxDocument = HydratedDocument<EmailOutboxAttrs>;

const emailOutboxSchema = new Schema<EmailOutboxAttrs>(
  {
    to: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    subject: { type: String, required: true, maxlength: 300 },
    html: { type: String, default: "" },
    text: { type: String, default: "" },
    category: { type: String, enum: EMAIL_CATEGORIES, required: true },
    transport: { type: String, enum: EMAIL_TRANSPORTS, required: true },
    status: { type: String, enum: EMAIL_STATUSES, required: true },
    replyTo: { type: String, default: null, maxlength: 254 },
    error: { type: String, default: null, maxlength: 1000 },
    providerMessageId: { type: String, default: null, maxlength: 300 },
    skipReason: { type: String, default: null, maxlength: 100 },
    attempts: { type: Number, default: 0, min: 0 },
    sentAt: { type: Date, default: null },
  },
  { collection: "emailOutbox", timestamps: true },
);

emailOutboxSchema.index({ createdAt: -1 });
emailOutboxSchema.index({ to: 1, createdAt: -1 });
emailOutboxSchema.index({ status: 1, createdAt: 1 });

export const EmailOutboxModel = registerModel<EmailOutboxAttrs>("EmailOutbox", emailOutboxSchema);
