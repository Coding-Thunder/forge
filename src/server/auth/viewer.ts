import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { AccountStatus } from "@/lib/domain/enums";
import { isEmailDeliveryEnabled } from "@/lib/env";
import { getMembership, type Membership } from "@/server/billing/entitlements";
import {
  EmailNotVerifiedError,
  ForbiddenError,
  MembershipRequiredError,
  ReadOnlyError,
  UnauthenticatedError,
} from "@/server/errors";
import { logger } from "@/server/logger";
import { UserModel } from "@/server/models/user";
import { can, type Permission, type Role } from "./rbac";
import { asRoute, loginPathForCurrentRequest, membershipPathForCurrentRequest } from "./redirects";
import { getSignedInUser, isOnboardingComplete, type ViewerUserDoc } from "./session-user";
import { resolveSupportView, SUPPORT_VIEW_COOKIE } from "./support-view";

/**
 * The signed-in person, as pages, actions and services see them
 * (docs/ARCHITECTURE.md §12).
 *
 * - `getViewer()` is deduplicated per request with React `cache()` and never
 *   throws for "not signed in". Users that are not ACTIVE or are soft-deleted
 *   count as signed out.
 * - During an admin support view the viewer is the TARGET user with
 *   `supportView` filled in; every mutation is then refused by `requireActor`.
 * - Pages use `requireViewer` / `requireRole` / `requirePermission`, which
 *   redirect. Actions and mutating route handlers use `requireActor`, GET
 *   route handlers `requireApiViewer`; both throw.
 * - Payment Shield (§18): every guard requires membership access
 *   (`viewer.membership.hasAccess`) unless called with
 *   `membership: "exempt"`, which only the allowlisted pages, actions and
 *   routes pass.
 * - `lastActiveAt` is written at most once per 5 minutes per user and never
 *   during a support view.
 */

export interface SupportViewInfo {
  sessionId: string;
  adminId: string;
  adminName: string;
  adminRole: Role;
  startedAt: string;
  expiresAt: string;
  reason: string;
  canViewMessages: boolean;
}

export interface Viewer {
  /** Effective user (the target user during support view). */
  id: string;
  role: Role | null;
  fullName: string;
  username: string | null;
  email: string;
  /**
   * The verified-email requirement is met: the address is verified, or FORGE
   * sends no email (EMAIL_TRANSPORT=none), so verification is not required
   * (§19). The stored `user.emailVerified` is unchanged; admin pages show it.
   */
  emailVerified: boolean;
  /** Whether FORGE sends email, so an address can be verified at all. */
  emailVerificationAvailable: boolean;
  avatarUrl: string | null;
  status: AccountStatus;
  isDemo: boolean;
  onboardingComplete: boolean;
  onboardingStep: number;
  /** Payment Shield (§18), computed per request. */
  membership: Membership;
  supportView: SupportViewInfo | null;
}

export type Actor = Viewer & { supportView: null };

const LAST_ACTIVE_THROTTLE_MS = 5 * 60 * 1000;

export async function buildViewer(user: ViewerUserDoc, supportView: SupportViewInfo | null): Promise<Viewer> {
  const id = user._id.toHexString();
  const role = user.role ?? null;
  const isDemo = Boolean(user.isDemo);
  return {
    id,
    role,
    fullName: user.fullName,
    username: user.username ?? null,
    email: user.email,
    emailVerified: Boolean(user.emailVerified) || !isEmailDeliveryEnabled(),
    emailVerificationAvailable: isEmailDeliveryEnabled(),
    avatarUrl: user.avatar ?? null,
    status: user.status,
    isDemo,
    onboardingComplete: isOnboardingComplete(user),
    onboardingStep: user.onboarding?.step ?? 1,
    membership: await getMembership({ id, role, isDemo }),
    supportView,
  };
}

async function touchLastActive(user: ViewerUserDoc): Promise<void> {
  const now = Date.now();
  const last = user.lastActiveAt ? new Date(user.lastActiveAt).getTime() : 0;
  if (now - last < LAST_ACTIVE_THROTTLE_MS) return;
  try {
    const threshold = new Date(now - LAST_ACTIVE_THROTTLE_MS);
    await UserModel.updateOne(
      { _id: user._id, $or: [{ lastActiveAt: null }, { lastActiveAt: { $lt: threshold } }] },
      { $set: { lastActiveAt: new Date(now) } },
    );
  } catch (error) {
    logger.warn("auth.last_active_update_failed", { error });
  }
}

export const getViewer = cache(async (): Promise<Viewer | null> => {
  const user = await getSignedInUser();
  if (!user) return null;

  const supportCookie = (await cookies()).get(SUPPORT_VIEW_COOKIE)?.value;
  if (supportCookie) {
    const support = await resolveSupportView(user, supportCookie);
    if (support) return buildViewer(support.target, support.info);
  }

  await touchLastActive(user);
  return buildViewer(user, null);
});

/** Payment Shield (§18): "required" (the default) or "exempt" for the allowlisted pages, actions and routes. */
export type MembershipRequirement = "required" | "exempt";

export interface RequireViewerOptions {
  allowIncompleteOnboarding?: boolean;
  membership?: MembershipRequirement;
}

/**
 * Secure by default: only the exact value "exempt" skips the membership check.
 * Anything else (missing, a typo, a value built at runtime) means "required".
 */
function lacksMembership(viewer: Viewer, requirement: MembershipRequirement | undefined): boolean {
  if (requirement === "exempt") return false;
  return !viewer.membership.hasAccess;
}

async function requireSignedInViewer(allowIncompleteOnboarding: boolean | undefined): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect(await loginPathForCurrentRequest());
  if (!allowIncompleteOnboarding && !viewer.onboardingComplete) redirect(asRoute("/onboarding"));
  return viewer;
}

async function redirectWithoutMembership(viewer: Viewer, requirement: MembershipRequirement | undefined): Promise<void> {
  if (lacksMembership(viewer, requirement)) redirect(await membershipPathForCurrentRequest());
}

/**
 * For pages: signed out → /login?next=<current path>; onboarding incomplete →
 * /onboarding; no membership access (unless `membership: "exempt"`) →
 * /membership?next=<current path>.
 */
export async function requireViewer(opts: RequireViewerOptions = {}): Promise<Viewer> {
  const viewer = await requireSignedInViewer(opts.allowIncompleteOnboarding);
  await redirectWithoutMembership(viewer, opts.membership);
  return viewer;
}

/** For pages: like `requireViewer`; a wrong role → /unauthorized (checked before membership). */
export async function requireRole(roles: Role | Role[], opts: RequireViewerOptions = {}): Promise<Viewer> {
  const viewer = await requireSignedInViewer(opts.allowIncompleteOnboarding);
  const allowed = Array.isArray(roles) ? roles : [roles];
  if (!viewer.role || !allowed.includes(viewer.role)) redirect(asRoute("/unauthorized"));
  await redirectWithoutMembership(viewer, opts.membership);
  return viewer;
}

/** For pages: missing permission → /unauthorized (checked before membership). */
export async function requirePermission(
  permission: Permission,
  opts: { membership?: MembershipRequirement } = {},
): Promise<Viewer> {
  const viewer = await requireSignedInViewer(false);
  if (!can(viewer.role, permission)) redirect(asRoute("/unauthorized"));
  await redirectWithoutMembership(viewer, opts.membership);
  return viewer;
}

export interface RequireActorOptions {
  roles?: Role[];
  permission?: Permission;
  requireVerifiedEmail?: boolean;
  allowIncompleteOnboarding?: boolean;
  membership?: MembershipRequirement;
}

/**
 * For mutations (server actions, route handlers). Throws instead of
 * redirecting, checking in this order: UnauthenticatedError, ReadOnlyError
 * (any support view), ForbiddenError (onboarding incomplete, role,
 * permission), MembershipRequiredError (unless `membership: "exempt"`),
 * EmailNotVerifiedError.
 */
export async function requireActor(opts: RequireActorOptions = {}): Promise<Actor> {
  const viewer = await getViewer();
  if (!viewer) throw new UnauthenticatedError();
  if (viewer.supportView) throw new ReadOnlyError();
  if (!opts.allowIncompleteOnboarding && !viewer.onboardingComplete) {
    throw new ForbiddenError("Finish setting up your account first.");
  }
  if (opts.roles && (!viewer.role || !opts.roles.includes(viewer.role))) throw new ForbiddenError();
  if (opts.permission && !can(viewer.role, opts.permission)) throw new ForbiddenError();
  if (lacksMembership(viewer, opts.membership)) throw new MembershipRequiredError();
  if (opts.requireVerifiedEmail && !viewer.emailVerified) throw new EmailNotVerifiedError();
  return { ...viewer, supportView: null };
}

export interface RequireApiViewerOptions {
  roles?: Role[];
  permission?: Permission;
  allowIncompleteOnboarding?: boolean;
  membership?: MembershipRequirement;
}

/**
 * For GET route handlers: the checks of `requireViewer`, throwing instead of
 * redirecting (UnauthenticatedError 401, ForbiddenError 403,
 * MembershipRequiredError 402). Support view is allowed (reads only).
 */
export async function requireApiViewer(opts: RequireApiViewerOptions = {}): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) throw new UnauthenticatedError();
  if (!opts.allowIncompleteOnboarding && !viewer.onboardingComplete) {
    throw new ForbiddenError("Finish setting up your account first.");
  }
  if (opts.roles && (!viewer.role || !opts.roles.includes(viewer.role))) throw new ForbiddenError();
  if (opts.permission && !can(viewer.role, opts.permission)) throw new ForbiddenError();
  if (lacksMembership(viewer, opts.membership)) throw new MembershipRequiredError();
  return viewer;
}

/** Narrowing helper for code that holds a Viewer. */
export function isActor(viewer: Viewer): viewer is Actor {
  return viewer.supportView === null;
}
