import "server-only";
import type { ClientSession } from "mongoose";
import type { Role } from "@/server/auth/rbac";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import { logger, redactForLog } from "@/server/logger";
import { AuditLogModel } from "@/server/models/audit-log";
import { getClientIp, getRequestHeaders, getUserAgent } from "@/server/security/ip";

/**
 * Append-only audit log (docs/ARCHITECTURE.md §19).
 *
 * - `actor: null` records a system action (scripts, cron, webhooks).
 * - When the actor is a Viewer inside a support view, the entry is recorded
 *   against the ADMIN (never the viewed user) with `supportSession` set.
 * - IP address and user agent come from the current request when there is one.
 * - `metadata` goes through the logger's redaction (passwords, tokens,
 *   secrets and similar keys become "[redacted]"). Never pass request bodies.
 *
 * Inside a transaction pass `session` so the entry commits or rolls back with
 * the change it describes. `recordAudit` throws when the entry cannot be
 * written; use `recordAuditBestEffort` where a missing entry must not fail the
 * surrounding operation (for example failed sign-in attempts).
 */

export type AuditActor = Actor | Viewer | { id: string; role: Role | null } | null;

export interface AuditEntry {
  actor: AuditActor;
  action: string;
  targetType: string;
  targetId?: string;
  targetUserId?: string;
  metadata?: Record<string, unknown>;
  session?: ClientSession | null;
  /** Set by the support-view service for entries about a support session itself. */
  supportSessionId?: string;
}

function hasSupportView(actor: AuditActor): actor is Viewer {
  return actor !== null && "supportView" in actor && actor.supportView !== null && actor.supportView !== undefined;
}

function objectIdOrNull(value: string | null | undefined) {
  return value && isObjectIdString(value) ? toObjectId(value) : null;
}

function sanitiseMetadata(metadata: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!metadata) return {};
  const redacted = redactForLog(metadata);
  return redacted && typeof redacted === "object" && !Array.isArray(redacted) ? (redacted as Record<string, unknown>) : {};
}

export async function recordAudit(entry: AuditEntry): Promise<void> {
  let actorId: string | null = null;
  let actorRole: string | null = null;
  let supportSessionId: string | null = entry.supportSessionId ?? null;

  if (hasSupportView(entry.actor) && entry.actor.supportView) {
    actorId = entry.actor.supportView.adminId;
    actorRole = entry.actor.supportView.adminRole;
    supportSessionId = supportSessionId ?? entry.actor.supportView.sessionId;
  } else if (entry.actor) {
    actorId = entry.actor.id;
    actorRole = entry.actor.role;
  }

  const requestHeaders = await getRequestHeaders();
  await connectDB();
  const doc = {
    actor: objectIdOrNull(actorId),
    actorRole,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId ?? null,
    targetUser: objectIdOrNull(entry.targetUserId),
    supportSession: objectIdOrNull(supportSessionId),
    metadata: sanitiseMetadata(entry.metadata),
    ip: requestHeaders ? getClientIp(requestHeaders) : null,
    userAgent: requestHeaders ? getUserAgent(requestHeaders) : null,
  };
  if (entry.session) {
    await AuditLogModel.create([doc], { session: entry.session });
  } else {
    await AuditLogModel.create(doc);
  }
}

/** Like `recordAudit`, but logs instead of throwing when the entry cannot be written. */
export async function recordAuditBestEffort(entry: Omit<AuditEntry, "session">): Promise<void> {
  try {
    await recordAudit(entry);
  } catch (error) {
    logger.error("audit.write_failed", { action: entry.action, targetType: entry.targetType, error });
  }
}
