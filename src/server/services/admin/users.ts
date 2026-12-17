import "server-only";
import { randomBytes } from "node:crypto";
import type { ClientSession, QueryFilter } from "mongoose";
import {
  ACCOUNT_STATUSES,
  ACCOUNT_STATUS_LABELS,
  ROLES,
  ROLE_LABELS,
  type AccountStatus,
  type PaymentEnvironment,
  type PaymentProvider,
  type Role,
  type SubscriptionEndedReason,
  type SubscriptionPlan,
  type SubscriptionSource,
  type SubscriptionStatus,
  type TransactionKind,
  type TransactionStatus,
} from "@/lib/domain/enums";
import type { PageParams, Paginated } from "@/lib/pagination";
import {
  USER_MEMBERSHIP_FILTERS,
  type DataRealmFilter,
  type UserMembershipFilter,
  type UserStatusAction,
} from "@/lib/validation/admin";
import { searchParamEnum, searchParamText, type SearchParamsRecord } from "@/lib/validation/common";
import { absoluteUrl } from "@/lib/env";
import { recordAudit } from "@/server/audit";
import { revokeUserSessions } from "@/server/auth/admin-users";
import { getAuth } from "@/server/auth/auth";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { getMembership, type Membership } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel, type LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { ContractModel } from "@/server/models/contract";
import { DisputeModel } from "@/server/models/dispute";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { JobModel } from "@/server/models/job";
import { ProposalModel } from "@/server/models/proposal";
import { ReportModel } from "@/server/models/report";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel, type UserAttrs } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { assertCanModerate, assertSameDataRealm } from "@/server/security/demo-guard";
import { isMemberRole } from "@/server/services/billing/shared";
import { publicListingsChanged, retireUserListings } from "@/server/services/jobs/service";
import type { RetireListingsResult } from "@/server/services/jobs/types";
import { listUserAuditEntries, type AdminAuditEntryDTO } from "./audit-logs";
import { assertAdminPermission, containsPattern, loadUserRefs, parseDataRealm, realmFilter, type AdminViewer } from "./shared";

/**
 * Users in the admin console (F8): list and detail reads (admin.users.read),
 * suspend / ban / reactivate (admin.users.manage; staff accounts need
 * admin.users.manage_admins) and role changes (SUPER_ADMIN only).
 *
 * Suspension pauses the person's open jobs and banning closes their listings
 * (F4 `retireUserListings`, same transaction), both sign them out everywhere
 * (A2 `revokeUserSessions`, after commit) and every change is audited with
 * the reason and the person is told by email.
 *
 * Sample members (§17 staff moderation): real staff may suspend, ban or
 * reactivate a seeded client or freelancer, which hides it and its listings
 * from the marketplace. The seeded account is changed in place, never
 * notified and never signed out. Every other change (sign-out, role,
 * membership, support view) still refuses sample accounts.
 */

type LeanUser = LeanDocument<UserAttrs>;

const STAFF_ROLES: readonly Role[] = ["ADMIN", "SUPER_ADMIN"];

function isStaff(role: Role | null | undefined): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

// List ------------------------------------------------------------------------------------

export interface AdminUserFilters {
  q?: string;
  /** A role, or "NONE" for accounts that have not chosen one. */
  role?: Role | "NONE";
  status?: AccountStatus;
  realm: DataRealmFilter;
  membership?: UserMembershipFilter;
}

export function parseAdminUserFilters(query: SearchParamsRecord): AdminUserFilters {
  return {
    q: searchParamText(query.q, 120),
    role: searchParamEnum(query.role, [...ROLES, "NONE"] as const),
    status: searchParamEnum(query.status, ACCOUNT_STATUSES),
    realm: parseDataRealm(query.data),
    membership: searchParamEnum(query.membership, USER_MEMBERSHIP_FILTERS),
  };
}

export interface AdminUserMembershipDTO {
  status: Membership["status"];
  plan: SubscriptionPlan | null;
  source: SubscriptionSource | null;
  periodEnd: string | null;
}

export interface AdminUserListItemDTO {
  id: string;
  fullName: string;
  email: string;
  username: string | null;
  role: Role | null;
  status: AccountStatus;
  isDemo: boolean;
  isShowcase: boolean;
  emailVerified: boolean;
  onboardingComplete: boolean;
  deleted: boolean;
  createdAt: string;
  lastActiveAt: string | null;
  membership: AdminUserMembershipDTO;
}

function toMembershipDTO(membership: Membership): AdminUserMembershipDTO {
  return { status: membership.status, plan: membership.plan, source: membership.source, periodEnd: membership.periodEnd };
}

/** User ids whose stored membership record matches the filter (null = filter by "has no record"). */
async function membershipUserFilter(filter: UserMembershipFilter): Promise<QueryFilter<UserAttrs>> {
  const now = new Date();
  const base = { isDemo: false };
  if (filter === "none") {
    const withRecord = await SubscriptionModel.distinct("user", base);
    return { _id: { $nin: withRecord }, role: { $nin: [...STAFF_ROLES] }, isDemo: false };
  }
  const conditions: Record<Exclude<UserMembershipFilter, "none">, Record<string, unknown>> = {
    active: { status: "ACTIVE", source: "PAYMENT", currentPeriodEnd: { $gt: now } },
    complimentary: { status: "ACTIVE", source: "COMPLIMENTARY", currentPeriodEnd: { $gt: now } },
    pending: { status: "PENDING" },
    failed: { status: "FAILED" },
    ended: { $or: [{ status: "EXPIRED" }, { status: "ACTIVE", currentPeriodEnd: { $lte: now } }] },
  };
  const ids = await SubscriptionModel.distinct("user", { ...base, ...conditions[filter] });
  return { _id: { $in: ids } };
}

export async function listAdminUsers(
  viewer: AdminViewer,
  filters: AdminUserFilters,
  params: PageParams,
): Promise<Paginated<AdminUserListItemDTO>> {
  assertAdminPermission(viewer, "admin.users.read");
  await connectDB();
  const query: QueryFilter<UserAttrs> = { ...realmFilter(filters.realm) };
  const and: QueryFilter<UserAttrs>[] = [];
  if (filters.q) {
    const pattern = containsPattern(filters.q);
    and.push({ $or: [{ fullName: pattern }, { email: pattern }, { username: pattern }] });
  }
  if (filters.role === "NONE") query.role = null;
  else if (filters.role) query.role = filters.role;
  if (filters.status) query.status = filters.status;
  if (filters.membership) and.push(await membershipUserFilter(filters.membership));
  if (and.length > 0) query.$and = and;

  const page = await paginateModel(UserModel, query, {
    params,
    sort: { createdAt: -1 },
    projection: {
      fullName: 1,
      email: 1,
      username: 1,
      role: 1,
      status: 1,
      isDemo: 1,
      isShowcase: 1,
      emailVerified: 1,
      onboarding: 1,
      deletedAt: 1,
      createdAt: 1,
      lastActiveAt: 1,
    },
    map: (user) => user,
  });
  const memberships = await Promise.all(
    page.items.map((user) => getMembership({ id: user._id.toHexString(), role: user.role ?? null, isDemo: Boolean(user.isDemo) })),
  );
  return {
    ...page,
    items: page.items.map((user, index) => ({
      id: user._id.toHexString(),
      fullName: user.fullName,
      email: user.email,
      username: user.username ?? null,
      role: user.role ?? null,
      status: user.status,
      isDemo: Boolean(user.isDemo),
      isShowcase: Boolean(user.isShowcase),
      emailVerified: Boolean(user.emailVerified),
      onboardingComplete: Boolean(user.onboarding?.completedAt),
      deleted: Boolean(user.deletedAt),
      createdAt: toIso(user.createdAt),
      lastActiveAt: toIsoOrNull(user.lastActiveAt),
      membership: toMembershipDTO(memberships[index]),
    })),
  };
}

// Detail ------------------------------------------------------------------------------------

export interface AdminUserSubscriptionDTO {
  id: string;
  plan: SubscriptionPlan;
  source: SubscriptionSource;
  environment: PaymentEnvironment;
  status: SubscriptionStatus;
  endedReason: SubscriptionEndedReason | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  periodsPaid: number;
  grantNote: string | null;
}

export interface AdminUserPaymentDTO {
  id: string;
  kind: TransactionKind;
  amount: number;
  status: TransactionStatus;
  provider: PaymentProvider;
  environment: PaymentEnvironment;
  plan: SubscriptionPlan | null;
  createdAt: string;
  capturedAt: string | null;
}

export interface AdminStatusHistoryItemDTO {
  id: string;
  action: string;
  title: string;
  reason: string | null;
  actorName: string | null;
  at: string;
}

export interface AdminUserCountsDTO {
  jobsPosted: number;
  openJobs: number;
  proposalsSent: number;
  contractsAsClient: number;
  contractsAsFreelancer: number;
  disputesRaised: number;
  reportsFiled: number;
  reportsAgainst: number;
}

export interface AdminUserDetailDTO {
  id: string;
  fullName: string;
  email: string;
  emailVerified: boolean;
  username: string | null;
  avatarUrl: string | null;
  role: Role | null;
  status: AccountStatus;
  statusReason: string | null;
  isDemo: boolean;
  isShowcase: boolean;
  deleted: boolean;
  onboardingComplete: boolean;
  onboardingStep: number;
  profileCompletion: number;
  createdAt: string;
  lastActiveAt: string | null;
  membership: Membership;
  subscription: AdminUserSubscriptionDTO | null;
  payments: AdminUserPaymentDTO[];
  counts: AdminUserCountsDTO;
  statusHistory: AdminStatusHistoryItemDTO[];
  recentAudit: AdminAuditEntryDTO[];
  /** The only active super admin (their role cannot be removed). */
  isLastSuperAdmin: boolean;
  /** Jobs, proposals, contracts or invitations exist, so a client/freelancer role switch is blocked. */
  hasMarketplaceActivity: boolean;
}

const STATUS_HISTORY_ACTIONS: Record<string, string> = {
  "user.suspended": "Suspended",
  "user.banned": "Banned",
  "user.reactivated": "Reactivated",
  "user.role_changed": "Role changed",
  "account.deactivated": "Deactivated by the account holder",
};

function metadataText(metadata: Record<string, unknown> | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value : null;
}

async function loadUser(userId: string): Promise<LeanUser> {
  if (!isObjectIdString(userId)) throw new NotFoundError("User not found.");
  await connectDB();
  const user = await UserModel.findById(toObjectId(userId)).lean<LeanUser>();
  if (!user) throw new NotFoundError("User not found.");
  return user;
}

async function countActiveSuperAdmins(session: ClientSession | null): Promise<number> {
  return UserModel.countDocuments({ role: "SUPER_ADMIN", status: "ACTIVE", deletedAt: null, isDemo: false }).session(session);
}

async function hasMarketplaceActivity(userId: string): Promise<boolean> {
  const id = toObjectId(userId);
  const found = await Promise.all([
    JobModel.exists({ client: id }),
    ProposalModel.exists({ $or: [{ freelancer: id }, { client: id }] }),
    ContractModel.exists({ $or: [{ client: id }, { freelancer: id }] }),
    JobInvitationModel.exists({ $or: [{ client: id }, { freelancer: id }] }),
  ]);
  return found.some(Boolean);
}

export async function getAdminUserDetail(viewer: AdminViewer, userId: string): Promise<AdminUserDetailDTO> {
  assertAdminPermission(viewer, "admin.users.read");
  const user = await loadUser(userId);
  const id = user._id;
  const idText = id.toHexString();

  const [
    membership,
    subscription,
    payments,
    jobsPosted,
    openJobs,
    proposalsSent,
    contractsAsClient,
    contractsAsFreelancer,
    disputesRaised,
    reportsFiled,
    reportsAgainst,
    statusDocs,
    superAdmins,
    activity,
  ] = await Promise.all([
    getMembership({ id: idText, role: user.role ?? null, isDemo: Boolean(user.isDemo) }),
    SubscriptionModel.findOne({ user: id }).sort({ currentPeriodEnd: -1, createdAt: -1 }).lean(),
    TransactionModel.find({ user: id, kind: { $in: ["SUBSCRIPTION_PAYMENT", "REFUND"] } })
      .sort({ createdAt: -1, _id: -1 })
      .limit(20)
      .lean(),
    JobModel.countDocuments({ client: id, deletedAt: null }),
    JobModel.countDocuments({ client: id, status: "OPEN", deletedAt: null }),
    ProposalModel.countDocuments({ freelancer: id }),
    ContractModel.countDocuments({ client: id }),
    ContractModel.countDocuments({ freelancer: id }),
    DisputeModel.countDocuments({ raisedBy: id }),
    ReportModel.countDocuments({ reporter: id }),
    ReportModel.countDocuments({ targetType: "USER", targetId: idText }),
    AuditLogModel.find({ targetUser: id, action: { $in: Object.keys(STATUS_HISTORY_ACTIONS) } })
      .sort({ createdAt: -1, _id: -1 })
      .limit(20)
      .lean(),
    UserModel.countDocuments({ role: "SUPER_ADMIN", status: "ACTIVE", deletedAt: null, isDemo: false }),
    hasMarketplaceActivity(idText),
  ]);

  const actorRefs = await loadUserRefs(statusDocs.map((doc) => doc.actor));
  const recentAudit = can(viewer.role, "admin.audit.read") ? await listUserAuditEntries(viewer, idText, 10) : [];

  return {
    id: idText,
    fullName: user.fullName,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    username: user.username ?? null,
    avatarUrl: user.avatar ?? null,
    role: user.role ?? null,
    status: user.status,
    statusReason: user.statusReason ?? null,
    isDemo: Boolean(user.isDemo),
    isShowcase: Boolean(user.isShowcase),
    deleted: Boolean(user.deletedAt),
    onboardingComplete: Boolean(user.onboarding?.completedAt),
    onboardingStep: user.onboarding?.step ?? 0,
    profileCompletion: user.profileCompletion ?? 0,
    createdAt: toIso(user.createdAt),
    lastActiveAt: toIsoOrNull(user.lastActiveAt),
    membership,
    subscription: subscription
      ? {
          id: subscription._id.toHexString(),
          plan: subscription.plan,
          source: subscription.source,
          environment: subscription.environment,
          status: subscription.status,
          endedReason: subscription.endedReason ?? null,
          currentPeriodEnd: toIsoOrNull(subscription.currentPeriodEnd),
          cancelAtPeriodEnd: Boolean(subscription.cancelAtPeriodEnd),
          periodsPaid: subscription.periodsPaid ?? 0,
          grantNote: subscription.grantNote ?? null,
        }
      : null,
    payments: payments.map((payment) => ({
      id: payment._id.toHexString(),
      kind: payment.kind,
      amount: payment.amount,
      status: payment.status,
      provider: payment.provider,
      environment: payment.environment,
      plan: payment.membership?.plan ?? null,
      createdAt: toIso(payment.createdAt),
      capturedAt: toIsoOrNull(payment.capturedAt),
    })),
    counts: {
      jobsPosted,
      openJobs,
      proposalsSent,
      contractsAsClient,
      contractsAsFreelancer,
      disputesRaised,
      reportsFiled,
      reportsAgainst,
    },
    statusHistory: statusDocs.map((doc) => {
      const metadata = doc.metadata as Record<string, unknown> | undefined;
      const from = metadataText(metadata, "from");
      const to = metadataText(metadata, "to");
      let title = STATUS_HISTORY_ACTIONS[doc.action] ?? doc.action;
      if (doc.action === "user.role_changed" && to) {
        title = `Role changed to ${ROLE_LABELS[to as Role] ?? to}${from ? ` (was ${ROLE_LABELS[from as Role] ?? from})` : ""}`;
      }
      const actor = doc.actor ? actorRefs.get(doc.actor.toHexString()) : undefined;
      return {
        id: doc._id.toHexString(),
        action: doc.action,
        title,
        reason: metadataText(metadata, "reason"),
        actorName: actor ? actor.fullName : null,
        at: toIso(doc.createdAt),
      };
    }),
    recentAudit,
    isLastSuperAdmin: user.role === "SUPER_ADMIN" && user.status === "ACTIVE" && superAdmins <= 1,
    hasMarketplaceActivity: activity,
  };
}

// Status changes ------------------------------------------------------------------------------

interface StatusTransition {
  from: readonly AccountStatus[];
  to: AccountStatus;
  audit: string;
  retire: "PAUSE" | "CLOSE" | null;
  revokeSessions: boolean;
}

const STATUS_TRANSITIONS: Record<UserStatusAction, StatusTransition> = {
  SUSPEND: { from: ["ACTIVE"], to: "SUSPENDED", audit: "user.suspended", retire: "PAUSE", revokeSessions: true },
  BAN: { from: ["ACTIVE", "SUSPENDED", "DEACTIVATED"], to: "BANNED", audit: "user.banned", retire: "CLOSE", revokeSessions: true },
  REACTIVATE: { from: ["SUSPENDED", "BANNED"], to: "ACTIVE", audit: "user.reactivated", retire: null, revokeSessions: false },
};

const STATUS_NOTICES: Record<UserStatusAction, { title: string; body: (reason: string) => string }> = {
  SUSPEND: {
    title: "Your FORGE account is suspended",
    body: (reason) =>
      `The FORGE team suspended your account. Your open jobs are paused and you cannot sign in until it is restored. Reason: ${reason}`,
  },
  BAN: {
    title: "Your FORGE account is closed",
    body: (reason) => `The FORGE team closed your account for breaking the terms of use. Reason: ${reason}`,
  },
  REACTIVATE: {
    title: "Your FORGE account is active again",
    body: () => "The FORGE team restored your account. You can sign in again. Paused jobs stay paused until you reopen them.",
  },
};

function statusConflictMessage(action: UserStatusAction, current: AccountStatus): string {
  if (action === "REACTIVATE") return "This account is already active.";
  if (current === "BANNED") return "This account is already banned.";
  if (action === "SUSPEND" && current === "SUSPENDED") return "This account is already suspended.";
  return `An account that is ${ACCOUNT_STATUS_LABELS[current].toLowerCase()} cannot be ${action === "SUSPEND" ? "suspended" : "banned"}.`;
}

/**
 * Throws unless the actor may change this account: not their own, staff
 * targets need manage_admins, not a deleted one, and the data realm rule
 * (§17). `sampleMembers` lets real staff reach a sample client or freelancer
 * (`assertCanModerate`); only status changes pass it.
 */
function assertCanManageUser(actor: Actor, user: LeanUser, what: string, options: { sampleMembers?: boolean } = {}): void {
  if (!can(actor.role, "admin.users.manage")) throw new ForbiddenError();
  if (user._id.toHexString() === actor.id) throw new ForbiddenError(`You cannot ${what} your own account.`);
  if (isStaff(user.role) && !can(actor.role, "admin.users.manage_admins")) {
    throw new ForbiddenError("Only a super admin can change another admin's account.");
  }
  if (user.deletedAt) throw new ConflictError("This account was deleted.");
  const realm = { isDemo: Boolean(user.isDemo) };
  if (options.sampleMembers && isMemberRole(user.role)) assertCanModerate(actor, realm);
  else assertSameDataRealm(actor, realm);
}

export interface UserStatusChangeResult {
  status: AccountStatus;
  listings: RetireListingsResult | null;
  /** A sample account: it was neither notified nor signed out. */
  isDemo: boolean;
}

export async function changeUserStatus(
  actor: Actor,
  input: { userId: string; action: UserStatusAction; reason: string },
): Promise<UserStatusChangeResult> {
  if (!can(actor.role, "admin.users.manage")) throw new ForbiddenError();
  const reason = input.reason.trim();
  const transition = STATUS_TRANSITIONS[input.action];
  const user = await loadUser(input.userId);
  const verb = input.action === "REACTIVATE" ? "reactivate" : input.action === "BAN" ? "ban" : "suspend";
  assertCanManageUser(actor, user, verb, { sampleMembers: true });
  if (!transition.from.includes(user.status)) throw new ConflictError(statusConflictMessage(input.action, user.status));
  if (input.action !== "REACTIVATE" && user.role === "SUPER_ADMIN") {
    const superAdmins = await countActiveSuperAdmins(null);
    if (user.status === "ACTIVE" && superAdmins <= 1) {
      throw new ConflictError("FORGE needs at least one active super admin. Make someone else a super admin first.");
    }
  }

  const userId = user._id.toHexString();
  const isDemo = Boolean(user.isDemo);
  const listings = await withTransaction(async (session) => {
    const updated = await UserModel.findOneAndUpdate(
      { _id: user._id, status: { $in: [...transition.from] }, deletedAt: null },
      { $set: { status: transition.to, statusReason: input.action === "REACTIVATE" ? null : reason } },
      { returnDocument: "after", session },
    ).lean<LeanUser>();
    if (!updated) throw new ConflictError("This account was just changed. Refresh the page and try again.");
    if (updated.role === "SUPER_ADMIN" && transition.to !== "ACTIVE" && (await countActiveSuperAdmins(session)) < 1) {
      throw new ConflictError("FORGE needs at least one active super admin. Make someone else a super admin first.");
    }
    const retired = transition.retire ? await retireUserListings(userId, transition.retire, session) : null;
    await recordAudit({
      actor,
      action: transition.audit,
      targetType: "user",
      targetId: userId,
      targetUserId: userId,
      metadata: { reason, from: user.status, to: transition.to, ...(retired ? { listings: { ...retired } } : {}), targetIsDemo: isDemo },
      session,
    });
    // Sample accounts are not notified (§17): the notice would be a sample record outside any seeded batch.
    if (!isDemo) {
      const notice = STATUS_NOTICES[input.action];
      await notify({
        userId,
        type: "ACCOUNT_UPDATED",
        title: notice.title,
        body: notice.body(reason),
        email: { subject: notice.title, category: "ACCOUNT" },
        session,
      });
    }
    return retired;
  });

  if (listings && (listings.jobsPaused > 0 || listings.jobsClosed > 0)) publicListingsChanged();
  // Sample accounts keep their sessions: only the showcase accounts can sign in at all, and the
  // viewer loader treats any account that is not ACTIVE as signed out (§12).
  if (transition.revokeSessions && !isDemo) await revokeUserSessions(userId);
  return { status: transition.to, listings, isDemo };
}

/** Signs the person out on every device (admin.users.manage; audited). */
export async function signOutUserEverywhere(actor: Actor, userId: string, reason: string): Promise<void> {
  if (!can(actor.role, "admin.users.manage")) throw new ForbiddenError();
  const user = await loadUser(userId);
  assertCanManageUser(actor, user, "sign out");
  await recordAudit({
    actor,
    action: "user.sessions_revoked",
    targetType: "user",
    targetId: user._id.toHexString(),
    targetUserId: user._id.toHexString(),
    metadata: { reason: reason.trim() },
  });
  await revokeUserSessions(user._id.toHexString());
}

// Password reset links ---------------------------------------------------------------------------

/** How long an admin-issued reset link works: the same hour as an emailed one (auth.ts). */
export const PASSWORD_RESET_LINK_TTL_SEC = 60 * 60;

export interface PasswordResetLinkDTO {
  /** The one-time link to give the account's owner. Shown once; never stored or logged by FORGE. */
  url: string;
  expiresAt: string;
}

/**
 * Creates a one-time password reset link for an active account
 * (admin.users.manage, staff accounts need manage_admins; audited without the
 * link). This is how passwords are reset when FORGE sends no email
 * (EMAIL_TRANSPORT=none, docs/ARCHITECTURE.md §19): the person asks through
 * the contact form, and the admin gives the link to the account's owner only.
 *
 * The token is a Better Auth password-reset token, stored the way Better Auth
 * stores its own: it works once, expires after an hour, and setting the new
 * password signs the person out everywhere (`revokeSessionsOnPasswordReset`).
 */
export async function createPasswordResetLink(actor: Actor, userId: string, reason: string): Promise<PasswordResetLinkDTO> {
  if (!can(actor.role, "admin.users.manage")) throw new ForbiddenError();
  const user = await loadUser(userId);
  assertCanManageUser(actor, user, "create a password reset link for");
  if (user.isDemo) throw new ConflictError("Sample accounts have no password to reset.");
  if (user.status !== "ACTIVE") throw new ConflictError("Only active accounts can sign in. Reactivate the account first.");

  const id = user._id.toHexString();
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_LINK_TTL_SEC * 1000);
  const context = await (await getAuth()).$context;
  await context.internalAdapter.createVerificationValue({ value: id, identifier: `reset-password:${token}`, expiresAt });
  await recordAudit({
    actor,
    action: "user.password_reset_link_created",
    targetType: "user",
    targetId: id,
    targetUserId: id,
    metadata: { reason: reason.trim(), expiresAt: expiresAt.toISOString() },
  });
  return { url: absoluteUrl(`/reset-password?token=${encodeURIComponent(token)}`), expiresAt: expiresAt.toISOString() };
}

// Roles ------------------------------------------------------------------------------------------

/**
 * SUPER_ADMIN only. Never your own role, never removes the last active super
 * admin, and a client/freelancer switch is refused once the account has
 * marketplace activity (its jobs, proposals and contracts belong to the old
 * side).
 */
export async function changeUserRole(actor: Actor, input: { userId: string; role: Role; reason: string }): Promise<{ role: Role }> {
  if (!can(actor.role, "admin.users.manage_admins")) throw new ForbiddenError("Only a super admin can change roles.");
  const reason = input.reason.trim();
  const user = await loadUser(input.userId);
  const userId = user._id.toHexString();
  if (userId === actor.id) throw new ForbiddenError("You cannot change your own role.");
  if (user.deletedAt) throw new ConflictError("This account was deleted.");
  assertSameDataRealm(actor, { isDemo: Boolean(user.isDemo) });
  const from = user.role ?? null;
  if (from === input.role) throw new ConflictError("This account already has that role.");

  const removesSuperAdmin = from === "SUPER_ADMIN";
  if (removesSuperAdmin && user.status === "ACTIVE" && (await countActiveSuperAdmins(null)) <= 1) {
    throw new ConflictError("FORGE needs at least one active super admin. Make someone else a super admin first.");
  }
  if (from !== null && !isStaff(from) && (await hasMarketplaceActivity(userId))) {
    throw new ConflictError(
      `This account has jobs, proposals or contracts as a ${ROLE_LABELS[from].toLowerCase()}, so its role cannot change.`,
    );
  }

  await withTransaction(async (session) => {
    const updated = await UserModel.findOneAndUpdate(
      { _id: user._id, role: from, deletedAt: null },
      { $set: { role: input.role } },
      { returnDocument: "after", session },
    ).lean<LeanUser>();
    if (!updated) throw new ConflictError("This account was just changed. Refresh the page and try again.");
    if (removesSuperAdmin && (await countActiveSuperAdmins(session)) < 1) {
      throw new ConflictError("FORGE needs at least one active super admin. Make someone else a super admin first.");
    }
    await recordAudit({
      actor,
      action: "user.role_changed",
      targetType: "user",
      targetId: userId,
      targetUserId: userId,
      metadata: { reason, from, to: input.role },
      session,
    });
    await notify({
      userId,
      type: "ACCOUNT_UPDATED",
      title: "Your FORGE role changed",
      body: `The FORGE team changed your account role to ${ROLE_LABELS[input.role]}. Reason: ${reason}`,
      email: { subject: "Your FORGE role changed", category: "ACCOUNT" },
      session,
    });
  });

  // Removing staff access ends every session at once (including any support view it started).
  if (isStaff(from) && !isStaff(input.role)) await revokeUserSessions(userId);
  return { role: input.role };
}
