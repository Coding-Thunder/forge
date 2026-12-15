import "server-only";
import type { Route } from "next";
import { cookies } from "next/headers";
import { env } from "@/lib/env";
import { SUPPORT_REASON_MAX_LENGTH, SUPPORT_REASON_MIN_LENGTH } from "@/lib/validation/auth";
import { recordAudit, recordAuditBestEffort } from "@/server/audit";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso } from "@/server/db/dto";
import { DemoRestrictedError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { SupportSessionModel, type SupportSessionEndReason } from "@/server/models/support-session";
import { signValue, verifySignedValue } from "@/server/security/crypto";
import { getClientIp, getRequestHeaders, getUserAgent } from "@/server/security/ip";
import { can, type Role } from "./rbac";
import { asRoute } from "./redirects";
import { getSignedInUser, loadViewerUser, type ViewerUserDoc } from "./session-user";
import type { Actor, SupportViewInfo } from "./viewer";

/**
 * Support view (docs/ARCHITECTURE.md §13): an admin with `support.view` sees
 * FORGE as a client or freelancer sees it, read-only and audited.
 *
 * - A `supportSessions` document records who, whom, why and until when
 *   (30 minutes). The httpOnly cookie `forge_support` carries the session id
 *   signed with HMAC-SHA256 (BETTER_AUTH_SECRET).
 * - On every request `getViewer()` re-validates: the signed-in user is still
 *   an admin with `support.view`, the session belongs to them, has not ended
 *   and has not expired. Expired sessions are ended lazily and audited once
 *   (`support_view.expired`).
 * - Reading never causes side effects; `requireActor()` rejects every
 *   mutation while the cookie is honoured.
 */

export const SUPPORT_VIEW_COOKIE = "forge_support";
export const SUPPORT_VIEW_TTL_MS = 30 * 60 * 1000;

const COOKIE_PURPOSE = "support-view";

type SupportTargetRole = Extract<Role, "CLIENT" | "FREELANCER">;

function isSupportTarget(role: Role | null | undefined): role is SupportTargetRole {
  return role === "CLIENT" || role === "FREELANCER";
}

function cookieOptions(maxAgeSec: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env().APP_URL.startsWith("https://"),
    path: "/",
    maxAge: maxAgeSec,
  };
}

function homeFor(role: SupportTargetRole): Route {
  return asRoute(role === "CLIENT" ? "/client/dashboard" : "/dashboard");
}

/** Starts a support view for `actor` (an admin) and sets the cookie. */
export async function startSupportView(actor: Actor, targetUserId: string, reason: string): Promise<{ redirectTo: Route }> {
  if (!can(actor.role, "support.view")) throw new ForbiddenError("You do not have permission to open a support view.");
  const trimmedReason = reason.trim();
  if (trimmedReason.length < SUPPORT_REASON_MIN_LENGTH || trimmedReason.length > SUPPORT_REASON_MAX_LENGTH) {
    throw new ValidationError("Explain why you need to open this account.", {
      reason: [`Enter between ${SUPPORT_REASON_MIN_LENGTH} and ${SUPPORT_REASON_MAX_LENGTH} characters.`],
    });
  }
  if (!isObjectIdString(targetUserId)) throw new NotFoundError("User not found.");
  if (targetUserId === actor.id) throw new ValidationError("You cannot open a support view of your own account.");

  const target = await loadViewerUser(targetUserId);
  if (!target || target.deletedAt) throw new NotFoundError("User not found.");
  if (!isSupportTarget(target.role)) {
    throw new ForbiddenError("Support view is available only for client and freelancer accounts.");
  }
  // Sample accounts are not real people (§17): there is no one to support.
  if (target.isDemo) throw new DemoRestrictedError("This is a sample account, so support view is turned off for it.");

  await connectDB();
  const now = new Date();

  // One support view per admin at a time: end any that are still open.
  const open = await SupportSessionModel.find({ admin: actor.id, endedAt: null }).select({ _id: 1, targetUser: 1 }).lean();
  for (const previous of open) {
    const replaced = await SupportSessionModel.findOneAndUpdate(
      { _id: previous._id, endedAt: null },
      { $set: { endedAt: now, endReason: "REPLACED" } },
    ).lean();
    if (replaced) {
      await recordAudit({
        actor,
        action: "support_view.ended",
        targetType: "user",
        targetId: previous.targetUser.toHexString(),
        targetUserId: previous.targetUser.toHexString(),
        metadata: { endReason: "REPLACED" },
        supportSessionId: previous._id.toHexString(),
      });
    }
  }

  const requestHeaders = await getRequestHeaders();
  const canViewMessages = can(actor.role, "support.view_messages");
  const session = await SupportSessionModel.create({
    admin: actor.id,
    targetUser: targetUserId,
    reason: trimmedReason,
    startedAt: now,
    expiresAt: new Date(now.getTime() + SUPPORT_VIEW_TTL_MS),
    canViewMessages,
    ip: requestHeaders ? getClientIp(requestHeaders) : null,
    userAgent: requestHeaders ? getUserAgent(requestHeaders) : null,
  });
  const sessionId = session._id.toHexString();

  (await cookies()).set(SUPPORT_VIEW_COOKIE, signValue(sessionId, COOKIE_PURPOSE), cookieOptions(SUPPORT_VIEW_TTL_MS / 1000));

  await recordAudit({
    actor,
    action: "support_view.started",
    targetType: "user",
    targetId: targetUserId,
    targetUserId,
    metadata: { reason: trimmedReason, expiresAt: session.expiresAt.toISOString(), canViewMessages },
    supportSessionId: sessionId,
  });

  return { redirectTo: homeFor(target.role) };
}

async function markExpired(sessionId: string, expiresAt: Date, admin: { id: string; role: Role | null }, targetUserId: string): Promise<void> {
  const expired = await SupportSessionModel.findOneAndUpdate(
    { _id: sessionId, endedAt: null },
    { $set: { endedAt: expiresAt, endReason: "EXPIRED" } },
  ).lean();
  if (!expired) return;
  await recordAuditBestEffort({
    actor: admin,
    action: "support_view.expired",
    targetType: "user",
    targetId: targetUserId,
    targetUserId,
    metadata: { expiresAt: expiresAt.toISOString() },
    supportSessionId: sessionId,
  });
}

export interface ResolvedSupportView {
  target: ViewerUserDoc;
  info: SupportViewInfo;
}

/**
 * Validates the support-view cookie for the signed-in `admin`. Returns the
 * target account and the banner details, or null when the cookie must be
 * ignored (the admin then sees their own account).
 */
export async function resolveSupportView(admin: ViewerUserDoc, cookieValue: string): Promise<ResolvedSupportView | null> {
  const adminRole = admin.role;
  if (!adminRole || !can(adminRole, "support.view")) return null;
  const sessionId = verifySignedValue(cookieValue, COOKIE_PURPOSE);
  if (!sessionId || !isObjectIdString(sessionId)) return null;

  await connectDB();
  const session = await SupportSessionModel.findOne({ _id: sessionId, admin: admin._id, endedAt: null }).lean();
  if (!session) return null;

  const targetUserId = session.targetUser.toHexString();
  if (session.expiresAt.getTime() <= Date.now()) {
    await markExpired(sessionId, session.expiresAt, { id: admin._id.toHexString(), role: adminRole }, targetUserId);
    return null;
  }

  const target = await loadViewerUser(targetUserId);
  if (!target || target.deletedAt || !isSupportTarget(target.role)) return null;

  return {
    target,
    info: {
      sessionId,
      adminId: admin._id.toHexString(),
      adminName: admin.fullName,
      adminRole,
      startedAt: toIso(session.startedAt),
      expiresAt: toIso(session.expiresAt),
      reason: session.reason,
      canViewMessages: session.canViewMessages && can(adminRole, "support.view_messages"),
    },
  };
}

export interface EndedSupportView {
  sessionId: string;
  targetUserId: string;
}

/**
 * Ends the support view named by the cookie (if any) and deletes the cookie.
 * Works without `requireActor`: it only ends the admin's own session.
 */
export async function endSupportViewSession(
  reason: Extract<SupportSessionEndReason, "ENDED" | "SIGNED_OUT"> = "ENDED",
): Promise<EndedSupportView | null> {
  const store = await cookies();
  const raw = store.get(SUPPORT_VIEW_COOKIE)?.value;
  if (!raw) return null;
  store.delete(SUPPORT_VIEW_COOKIE);

  const sessionId = verifySignedValue(raw, COOKIE_PURPOSE);
  if (!sessionId || !isObjectIdString(sessionId)) return null;

  await connectDB();
  const admin = await getSignedInUser();
  const session = await SupportSessionModel.findOne({ _id: sessionId, endedAt: null }).lean();
  if (!session) return null;
  if (admin && !session.admin.equals(admin._id)) return null;

  const adminRef = { id: session.admin.toHexString(), role: admin?.role ?? null };
  const targetUserId = session.targetUser.toHexString();
  if (session.expiresAt.getTime() <= Date.now()) {
    await markExpired(sessionId, session.expiresAt, adminRef, targetUserId);
    return { sessionId, targetUserId };
  }

  const ended = await SupportSessionModel.findOneAndUpdate(
    { _id: sessionId, endedAt: null },
    { $set: { endedAt: new Date(), endReason: reason } },
  ).lean();
  if (ended) {
    await recordAuditBestEffort({
      actor: adminRef,
      action: "support_view.ended",
      targetType: "user",
      targetId: targetUserId,
      targetUserId,
      metadata: { endReason: reason },
      supportSessionId: sessionId,
    });
  }
  return { sessionId, targetUserId };
}

/** Ends the current support view (Interface, §13). */
export async function endSupportView(): Promise<void> {
  await endSupportViewSession("ENDED");
}

/**
 * Maintenance: ends sessions whose 30 minutes ran out without anyone looking
 * (they would otherwise stay open in the records). Returns how many ended.
 */
export async function expireStaleSupportSessions(now: Date = new Date()): Promise<number> {
  await connectDB();
  const stale = await SupportSessionModel.find({ endedAt: null, expiresAt: { $lte: now } })
    .select({ _id: 1, admin: 1, targetUser: 1, expiresAt: 1 })
    .limit(500)
    .lean();
  for (const session of stale) {
    await markExpired(
      session._id.toHexString(),
      session.expiresAt,
      { id: session.admin.toHexString(), role: null },
      session.targetUser.toHexString(),
    );
  }
  return stale.length;
}
