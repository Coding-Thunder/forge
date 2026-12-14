import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { registerModel } from "./_shared";

/**
 * auditLogs: append-only record of security-relevant and administrative
 * actions. Written only through `recordAudit()` (src/server/audit). There is
 * deliberately no update or delete path in application code.
 *
 * `actor` is null for system actions (scripts, cron). During a support view
 * the actor is the admin and `supportSession` points to the support session.
 * `metadata` is passed through the logger's redaction before it is stored.
 *
 * Owner: A2 (auth and platform core).
 */

export interface AuditLogAttrs {
  actor: Types.ObjectId | null;
  actorRole: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  targetUser?: Types.ObjectId | null;
  supportSession?: Types.ObjectId | null;
  metadata: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
  createdAt: Date;
}

export type AuditLogDocument = HydratedDocument<AuditLogAttrs>;

const auditLogSchema = new Schema<AuditLogAttrs>(
  {
    actor: { type: Schema.Types.ObjectId, ref: "User", default: null },
    actorRole: { type: String, default: null, maxlength: 40 },
    action: { type: String, required: true, trim: true, maxlength: 120 },
    targetType: { type: String, required: true, trim: true, maxlength: 60 },
    targetId: { type: String, default: null, maxlength: 200 },
    targetUser: { type: Schema.Types.ObjectId, ref: "User", default: null },
    supportSession: { type: Schema.Types.ObjectId, ref: "SupportSession", default: null },
    metadata: { type: Schema.Types.Mixed, default: () => ({}) },
    ip: { type: String, default: null, maxlength: 100 },
    userAgent: { type: String, default: null, maxlength: 500 },
  },
  {
    collection: "auditLogs",
    timestamps: { createdAt: true, updatedAt: false },
    minimize: false,
  },
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ targetUser: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

export const AuditLogModel = registerModel<AuditLogAttrs>("AuditLog", auditLogSchema);
