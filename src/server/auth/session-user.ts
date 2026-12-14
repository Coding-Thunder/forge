import "server-only";
import { cache } from "react";
import { unstable_rethrow } from "next/navigation";
import { isAPIError } from "better-auth/api";
import type { Types } from "mongoose";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString } from "@/server/db/dto";
import { DatabaseUnavailableError } from "@/server/errors";
import { logger } from "@/server/logger";
import { UserModel, type UserAttrs } from "@/server/models/user";
import { getRequestHeaders } from "@/server/security/ip";
import { getPlatformSettings } from "@/server/services/settings";
import { getAuth, type ForgeAuth } from "./auth";
import { isAdminRole } from "./rbac";

/**
 * The account behind the session cookie, before support view is applied.
 * Shared by the viewer (src/server/auth/viewer.ts) and the support-view
 * service, which needs the admin's own account while they view someone else.
 */

export type ViewerUserDoc = Pick<
  UserAttrs,
  | "fullName"
  | "email"
  | "emailVerified"
  | "avatar"
  | "username"
  | "role"
  | "status"
  | "isDemo"
  | "isShowcase"
  | "onboarding"
  | "lastActiveAt"
  | "deletedAt"
> & { _id: Types.ObjectId };

const VIEWER_USER_FIELDS = {
  fullName: 1,
  email: 1,
  emailVerified: 1,
  avatar: 1,
  username: 1,
  role: 1,
  status: 1,
  isDemo: 1,
  isShowcase: 1,
  onboarding: 1,
  lastActiveAt: 1,
  deletedAt: 1,
} as const;

export async function loadViewerUser(userId: string): Promise<ViewerUserDoc | null> {
  if (!isObjectIdString(userId)) return null;
  await connectDB();
  return UserModel.findById(userId).select(VIEWER_USER_FIELDS).lean<ViewerUserDoc>();
}

/** ACTIVE and not soft-deleted: the only accounts that count as signed in. */
export function isUsableAccount(user: Pick<ViewerUserDoc, "status" | "deletedAt"> | null): boolean {
  return user !== null && !user.deletedAt && user.status === "ACTIVE";
}

export function isOnboardingComplete(user: Pick<ViewerUserDoc, "role" | "onboarding">): boolean {
  if (isAdminRole(user.role)) return true;
  return Boolean(user.role) && Boolean(user.onboarding?.completedAt);
}

type SessionResult = Awaited<ReturnType<ForgeAuth["api"]["getSession"]>>;

/**
 * The Better Auth session for the current request (cookie cache bypassed, so
 * revocation is immediate). A database this process must not use is refused
 * (`ProductionSafetyError`, §27) before the session is read: by `connectDB()`
 * and by `getAuth()`, whose client runs the same checks itself.
 */
async function readSession(requestHeaders: Headers): Promise<SessionResult> {
  await connectDB();
  const auth = await getAuth();
  try {
    return await auth.api.getSession({ headers: requestHeaders, query: { disableCookieCache: true } });
  } catch (error) {
    unstable_rethrow(error);
    if (isAPIError(error)) return null;
    logger.error("auth.get_session_failed", { error });
    throw new DatabaseUnavailableError(error);
  }
}

/**
 * A showcase account counts as signed in only while sample sign-in is on
 * (§17). Checked on every request, so a showcase session that still exists
 * (or a cookie cache that still names it) stops working as soon as a super
 * admin turns `features.showcaseLogins` off; that change also deletes the
 * sessions.
 */
async function showcaseSessionAllowed(user: Pick<ViewerUserDoc, "isShowcase">): Promise<boolean> {
  if (user.isShowcase !== true) return true;
  return (await getPlatformSettings()).features.showcaseLogins;
}

/**
 * The signed-in account (the admin's own account during a support view), or
 * null when signed out or when the account may not be used.
 */
export const getSignedInUser = cache(async (): Promise<ViewerUserDoc | null> => {
  const requestHeaders = await getRequestHeaders();
  if (!requestHeaders?.get("cookie")) return null;
  const session = await readSession(requestHeaders);
  if (!session) return null;
  const user = await loadViewerUser(session.user.id);
  if (!user || !isUsableAccount(user)) return null;
  return (await showcaseSessionAllowed(user)) ? user : null;
});
