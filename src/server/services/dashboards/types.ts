import type { Route } from "next";
import type { NotificationType, ProposalStatus } from "@/lib/domain/enums";
import type { ClientSpendingSummary } from "@/server/services/billing/types";
import type { JobCardDTO } from "@/server/services/marketplace/types";
import type { ProfileChecklist } from "@/server/services/profile/completion";

/**
 * Dashboard read models (F9). Plain and serializable, so client components
 * may import these types. Amounts are integer paise; dates are ISO strings.
 * Every number comes from a query scoped to the viewer and the viewer's data
 * realm (demo accounts see demo records only, real accounts real ones).
 */

/**
 * A part of the dashboard that comes from another domain's service. It fails
 * on its own: the rest of the dashboard still renders and the section shows
 * an error state.
 */
export type DashboardSection<T> = { ok: true; data: T } | { ok: false };

/** One Monday-to-Sunday week in India (Asia/Kolkata). */
export interface WeeklyCountDTO {
  /** Monday 00:00 in India, as an ISO instant. */
  weekStart: string;
  /** Axis label: "7 Dec". */
  label: string;
  /** Tooltip and table label: "7 Dec to 13 Dec 2026". */
  rangeLabel: string;
  count: number;
}

export const ACTIVITY_KINDS = [
  "PROPOSAL_SUBMITTED",
  "PROPOSAL_SHORTLISTED",
  "PROPOSAL_REJECTED",
  "PROPOSAL_WITHDRAWN",
  "INVITATION_SENT",
  "OFFER_SENT",
  "OFFER_ACCEPTED",
  "OFFER_DECLINED",
  "OFFER_WITHDRAWN",
  "CONTRACT_COMPLETED",
  "CONTRACT_CANCELLED",
  "DISPUTE_OPENED",
  "CONTRACT_RESUMED",
  "MILESTONE_SUBMITTED",
  "MILESTONE_APPROVED",
  "MILESTONE_CHANGES_REQUESTED",
  "PAYMENT_PAID_ON_PLATFORM",
  "PAYMENT_RECORDED_OFF_PLATFORM",
  "PAYMENT_CONFIRMED",
  "REVIEW_RECEIVED",
  "REVIEW_GIVEN",
  "JOB_PUBLISHED",
] as const;

/**
 * What happened, independent of who is looking. Each kind has one possible
 * actor (only clients shortlist, only freelancers withdraw a proposal), so
 * the wording for the viewer follows from the viewer's role; reviews are
 * split into received and given on the server.
 */
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** One entry of the recent activity feed, built from the viewer's own records. */
export interface ActivityEventDTO {
  /** Stable key: the record and the change it comes from. */
  id: string;
  kind: ActivityKind;
  at: string;
  /** The job or contract title. */
  subject: string;
  /** The milestone title, for milestone and payment events. */
  detail: string | null;
  /** The other party (the client for freelancers, the freelancer for clients), when there is one. */
  counterpartyName: string | null;
  /** Whole stars, for reviews. */
  rating: number | null;
  /** Where the event can be followed up. */
  href: Route | null;
  /** From FORGE's simulated marketplace: money is labelled "Simulated", reviews "Sample review". */
  isDemo: boolean;
}

export interface NotificationPreviewDTO {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  /** Same-site paths only; anything else is dropped. */
  href: Route | null;
  unread: boolean;
  createdAt: string;
}

export interface NotificationsPreviewDTO {
  unreadCount: number;
  latest: NotificationPreviewDTO[];
}

/** Monthly or open-job allowance of the membership, from `getEntitlements()`. */
export interface PlanUsageDTO {
  used: number;
  limit: number;
  /** When a monthly allowance starts again (the next Asia/Kolkata month, ISO); null for allowances that do not reset. */
  resetsAt: string | null;
}

export interface ProposalCountsDTO {
  total: number;
  byStatus: Record<ProposalStatus, number>;
}

/**
 * A freelancer's earnings for the dashboard, from `getFreelancerEarningsSummary()`.
 * The two kinds of money are never added together.
 */
export interface FreelancerEarningsDTO {
  /** Milestone payments collected through FORGE. */
  paidOnPlatform: number;
  /** Paid outside FORGE, recorded by the client and confirmed by the freelancer. */
  recordedOffPlatform: number;
  /** `approvedUnpaid` plus `awaitingConfirmation`. */
  pendingPayments: number;
  approvedUnpaid: number;
  awaitingConfirmation: number;
  /** Amounts from FORGE's simulated marketplace: shown as "Simulated", never as earned or paid. */
  isDemo: boolean;
}

export interface FreelancerDashboardDTO {
  isDemo: boolean;
  profile: DashboardSection<ProfileChecklist>;
  proposals: ProposalCountsDTO;
  projects: { active: number; completed: number; offers: number };
  savedJobs: number;
  /** Pending invitations that have not expired. */
  invitations: number;
  earnings: DashboardSection<FreelancerEarningsDTO>;
  /** Proposals sent this Asia/Kolkata calendar month against the membership allowance. */
  usage: DashboardSection<PlanUsageDTO>;
  /** Proposals sent per week, oldest first (8 weeks, the current one last). */
  weekly: WeeklyCountDTO[];
  activity: DashboardSection<ActivityEventDTO[]>;
  recommendedJobs: DashboardSection<JobCardDTO[]>;
  notifications: DashboardSection<NotificationsPreviewDTO>;
}

export type AttentionItemDTO =
  | {
      kind: "NEW_PROPOSALS";
      id: string;
      jobTitle: string;
      /** Proposals still waiting for a first decision (submitted, not shortlisted or declined). */
      count: number;
      latestAt: string;
      href: Route;
    }
  | {
      kind: "MILESTONES_TO_REVIEW";
      id: string;
      contractTitle: string;
      freelancerName: string;
      count: number;
      /** When the longest-waiting milestone was submitted. */
      oldestSubmittedAt: string;
      href: Route;
    };

export interface ClientDashboardDTO {
  isDemo: boolean;
  /** Profile completion, for the "Complete profile" quick action. */
  profile: DashboardSection<ProfileChecklist>;
  jobs: { published: number; open: number; drafts: number; paused: number; closed: number };
  applications: {
    /** Proposals received on the client's jobs, withdrawn ones excluded (as on /client/applications). */
    received: number;
    shortlisted: number;
    /** Submitted and not yet shortlisted or declined. */
    toReview: number;
  };
  contracts: { active: number; offers: number; completed: number };
  spending: DashboardSection<ClientSpendingSummary>;
  /** Open jobs against the membership allowance. */
  usage: DashboardSection<PlanUsageDTO>;
  /** Proposals received per week, oldest first (8 weeks, the current one last). */
  weekly: WeeklyCountDTO[];
  attention: AttentionItemDTO[];
  activity: DashboardSection<ActivityEventDTO[]>;
  notifications: DashboardSection<NotificationsPreviewDTO>;
}
