import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { registerModel, type TimestampAttrs } from "./_shared";

/**
 * supportSessions: an admin's audited, read-only view of another user's
 * account (docs/ARCHITECTURE.md §13). Kept for audit (no TTL). A session is
 * active while `endedAt` is null and `expiresAt` is in the future.
 *
 * `endReason` records how it ended: "ENDED" (the admin ended it), "EXPIRED"
 * (noticed lazily after `expiresAt`), "REPLACED" (the admin started another
 * one) or "SIGNED_OUT".
 *
 * Owner: A2 (auth and platform core).
 */

export const SUPPORT_SESSION_END_REASONS = ["ENDED", "EXPIRED", "REPLACED", "SIGNED_OUT"] as const;
export type SupportSessionEndReason = (typeof SUPPORT_SESSION_END_REASONS)[number];

export interface SupportSessionAttrs extends TimestampAttrs {
  admin: Types.ObjectId;
  targetUser: Types.ObjectId;
  reason: string;
  startedAt: Date;
  expiresAt: Date;
  endedAt?: Date | null;
  endReason?: SupportSessionEndReason | null;
  canViewMessages: boolean;
  ip?: string | null;
  userAgent?: string | null;
}

export type SupportSessionDocument = HydratedDocument<SupportSessionAttrs>;

const supportSessionSchema = new Schema<SupportSessionAttrs>(
  {
    admin: { type: Schema.Types.ObjectId, ref: "User", required: true },
    targetUser: { type: Schema.Types.ObjectId, ref: "User", required: true },
    reason: { type: String, required: true, trim: true, minlength: 10, maxlength: 500 },
    startedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
    endReason: { type: String, enum: SUPPORT_SESSION_END_REASONS, default: null },
    canViewMessages: { type: Boolean, default: false },
    ip: { type: String, default: null, maxlength: 100 },
    userAgent: { type: String, default: null, maxlength: 500 },
  },
  { collection: "supportSessions", timestamps: true },
);

supportSessionSchema.index({ admin: 1, endedAt: 1 });
supportSessionSchema.index({ targetUser: 1, startedAt: -1 });

export const SupportSessionModel = registerModel<SupportSessionAttrs>("SupportSession", supportSessionSchema);
