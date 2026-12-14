import type {
  AccountStatus,
  MembershipStatus,
  Role,
  SubscriptionPlan,
  SubscriptionSource,
} from "@/lib/domain/enums";

/**
 * The viewer as client components see it (docs/ARCHITECTURE.md §12). Server
 * layouts convert the server `Viewer` with `toClientViewer`, which copies an
 * explicit allow-list of fields so nothing else ever reaches the browser.
 */
export interface ClientSupportView {
  sessionId: string;
  adminId: string;
  adminName: string;
  adminRole: Role;
  startedAt: string;
  expiresAt: string;
  reason: string;
  canViewMessages: boolean;
}

/**
 * The viewer's membership (Payment Shield, §18) as the browser sees it: an
 * allow-listed copy of the server `Membership`. Display only; the server
 * decides access on every request.
 */
export interface ClientMembership {
  status: MembershipStatus;
  /** STAFF, DEMO or ACTIVE. */
  hasAccess: boolean;
  plan: SubscriptionPlan | null;
  source: SubscriptionSource | null;
  /** ISO end of the current (or last) paid period. */
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /** ACTIVE and the period ends within 3 days. */
  renewalDueSoon: boolean;
  /** PENDING: the open checkout, for its status page (`/membership/status?tx=`). */
  pendingTransactionId: string | null;
}

export interface ClientViewer {
  id: string;
  role: Role | null;
  fullName: string;
  username: string | null;
  email: string;
  emailVerified: boolean;
  avatarUrl: string | null;
  status: AccountStatus;
  isDemo: boolean;
  onboardingComplete: boolean;
  onboardingStep: number;
  membership: ClientMembership;
  supportView: ClientSupportView | null;
}

export function toClientViewer(viewer: ClientViewer): ClientViewer;
export function toClientViewer(viewer: ClientViewer | null): ClientViewer | null;
export function toClientViewer(viewer: ClientViewer | null): ClientViewer | null {
  if (!viewer) return null;
  const support = viewer.supportView;
  const membership = viewer.membership;
  return {
    id: viewer.id,
    role: viewer.role,
    fullName: viewer.fullName,
    username: viewer.username,
    email: viewer.email,
    emailVerified: viewer.emailVerified,
    avatarUrl: viewer.avatarUrl,
    status: viewer.status,
    isDemo: viewer.isDemo,
    onboardingComplete: viewer.onboardingComplete,
    onboardingStep: viewer.onboardingStep,
    membership: {
      status: membership.status,
      hasAccess: membership.hasAccess,
      plan: membership.plan,
      source: membership.source,
      periodEnd: membership.periodEnd,
      cancelAtPeriodEnd: membership.cancelAtPeriodEnd,
      renewalDueSoon: membership.renewalDueSoon,
      pendingTransactionId: membership.pendingTransactionId,
    },
    supportView: support
      ? {
          sessionId: support.sessionId,
          adminId: support.adminId,
          adminName: support.adminName,
          adminRole: support.adminRole,
          startedAt: support.startedAt,
          expiresAt: support.expiresAt,
          reason: support.reason,
          canViewMessages: support.canViewMessages,
        }
      : null,
  };
}
