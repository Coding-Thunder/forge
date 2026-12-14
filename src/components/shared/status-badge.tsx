import type * as React from "react";
import { Badge } from "@/components/ui/badge";
import {
  ACCOUNT_STATUS_LABELS,
  AVAILABILITY_LABELS,
  CONTACT_STATUS_LABELS,
  CONTRACT_STATUS_LABELS,
  DEMO_BATCH_STATUS_LABELS,
  DISPUTE_STATUS_LABELS,
  INVITATION_STATUS_LABELS,
  INVOICE_STATUS_LABELS,
  JOB_STATUS_LABELS,
  MEMBERSHIP_STATUS_LABELS,
  MILESTONE_PAYMENT_STATUS_LABELS,
  MILESTONE_STATUS_LABELS,
  MODERATION_STATUS_LABELS,
  PAYMENT_ENVIRONMENT_LABELS,
  PROPOSAL_STATUS_LABELS,
  REPORT_STATUS_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  TRANSACTION_STATUS_LABELS,
  WEBHOOK_EVENT_STATUS_LABELS,
  WITHDRAWAL_STATUS_LABELS,
  type AccountStatus,
  type AvailabilityStatus,
  type ContactStatus,
  type ContractStatus,
  type DemoBatchStatus,
  type DisputeStatus,
  type EmailStatus,
  type InvitationStatus,
  type InvoiceStatus,
  type JobStatus,
  type MembershipStatus,
  type MilestonePaymentStatus,
  type MilestoneStatus,
  type ModerationStatus,
  type PaymentEnvironment,
  type ProposalStatus,
  type ReportStatus,
  type SubscriptionStatus,
  type TransactionStatus,
  type WebhookEventStatus,
  type WithdrawalStatus,
} from "@/lib/domain/enums";
import { cn } from "@/lib/utils";

/**
 * Status tones. `success` = done or healthy, `info` = in progress,
 * `warning` = waiting on someone or needs attention, `danger` = failed or
 * blocked, `accent` = highlighted (ember), `neutral` = inactive or closed.
 */
export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger" | "accent";

const EMAIL_STATUS_LABELS: Record<EmailStatus, string> = {
  QUEUED: "Queued",
  SENT: "Sent",
  FAILED: "Failed",
  SKIPPED: "Skipped",
};

interface StatusDefinition<S extends string> {
  labels: Record<S, string>;
  tones: Record<S, StatusTone>;
}

function define<S extends string>(labels: Record<S, string>, tones: Record<S, StatusTone>): StatusDefinition<S> {
  return { labels, tones };
}

/** Every status enum in `@/lib/domain/enums`, with its label map and tone per value. */
export const STATUS_DEFINITIONS = {
  account: define<AccountStatus>(ACCOUNT_STATUS_LABELS, {
    ACTIVE: "success",
    SUSPENDED: "warning",
    BANNED: "danger",
    DEACTIVATED: "neutral",
  }),
  availability: define<AvailabilityStatus>(AVAILABILITY_LABELS, {
    AVAILABLE: "success",
    LIMITED: "warning",
    UNAVAILABLE: "neutral",
  }),
  job: define<JobStatus>(JOB_STATUS_LABELS, {
    DRAFT: "neutral",
    OPEN: "success",
    PAUSED: "warning",
    CLOSED: "neutral",
    FILLED: "info",
  }),
  moderation: define<ModerationStatus>(MODERATION_STATUS_LABELS, {
    OK: "success",
    FLAGGED: "warning",
    REMOVED: "danger",
  }),
  proposal: define<ProposalStatus>(PROPOSAL_STATUS_LABELS, {
    SUBMITTED: "info",
    SHORTLISTED: "accent",
    ACCEPTED: "success",
    REJECTED: "neutral",
    WITHDRAWN: "neutral",
  }),
  invitation: define<InvitationStatus>(INVITATION_STATUS_LABELS, {
    PENDING: "warning",
    ACCEPTED: "success",
    DECLINED: "neutral",
    EXPIRED: "neutral",
  }),
  contract: define<ContractStatus>(CONTRACT_STATUS_LABELS, {
    PENDING_ACCEPTANCE: "warning",
    ACTIVE: "info",
    COMPLETED: "success",
    CANCELLED: "neutral",
    DECLINED: "neutral",
    DISPUTED: "danger",
  }),
  milestone: define<MilestoneStatus>(MILESTONE_STATUS_LABELS, {
    PENDING: "neutral",
    IN_PROGRESS: "info",
    SUBMITTED: "warning",
    CHANGES_REQUESTED: "warning",
    APPROVED: "success",
    CANCELLED: "neutral",
  }),
  milestonePayment: define<MilestonePaymentStatus>(MILESTONE_PAYMENT_STATUS_LABELS, {
    UNPAID: "neutral",
    PENDING: "warning",
    PAID_ON_PLATFORM: "success",
    RECORDED_OFF_PLATFORM: "info",
    CONFIRMED_OFF_PLATFORM: "success",
  }),
  dispute: define<DisputeStatus>(DISPUTE_STATUS_LABELS, {
    OPEN: "danger",
    UNDER_REVIEW: "warning",
    RESOLVED: "success",
    CLOSED: "neutral",
  }),
  report: define<ReportStatus>(REPORT_STATUS_LABELS, {
    OPEN: "warning",
    ACTIONED: "success",
    DISMISSED: "neutral",
  }),
  transaction: define<TransactionStatus>(TRANSACTION_STATUS_LABELS, {
    CREATED: "neutral",
    PENDING: "warning",
    CAPTURED: "success",
    FAILED: "danger",
    REFUNDED: "info",
    RECORDED: "neutral",
  }),
  subscription: define<SubscriptionStatus>(SUBSCRIPTION_STATUS_LABELS, {
    PENDING: "warning",
    ACTIVE: "success",
    EXPIRED: "neutral",
    FAILED: "danger",
  }),
  /** A viewer's computed membership (§18), not the stored subscription status. */
  membership: define<MembershipStatus>(MEMBERSHIP_STATUS_LABELS, {
    STAFF: "neutral",
    DEMO: "accent",
    ACTIVE: "success",
    PENDING: "warning",
    FAILED: "danger",
    EXPIRED: "neutral",
    NONE: "neutral",
  }),
  invoice: define<InvoiceStatus>(INVOICE_STATUS_LABELS, {
    PAID: "success",
    VOID: "neutral",
  }),
  withdrawal: define<WithdrawalStatus>(WITHDRAWAL_STATUS_LABELS, {
    REQUESTED: "warning",
    APPROVED: "info",
    PAID: "success",
    REJECTED: "danger",
    CANCELLED: "neutral",
  }),
  webhookEvent: define<WebhookEventStatus>(WEBHOOK_EVENT_STATUS_LABELS, {
    PROCESSED: "success",
    IGNORED: "neutral",
    FAILED: "danger",
  }),
  demoBatch: define<DemoBatchStatus>(DEMO_BATCH_STATUS_LABELS, {
    SEEDING: "info",
    COMPLETE: "success",
    FAILED: "danger",
    RESET: "neutral",
  }),
  contact: define<ContactStatus>(CONTACT_STATUS_LABELS, {
    NEW: "info",
    HANDLED: "neutral",
  }),
  email: define<EmailStatus>(EMAIL_STATUS_LABELS, {
    QUEUED: "neutral",
    SENT: "success",
    FAILED: "danger",
    SKIPPED: "neutral",
  }),
  paymentEnvironment: define<PaymentEnvironment>(PAYMENT_ENVIRONMENT_LABELS, {
    TEST: "warning",
    LIVE: "success",
    NONE: "neutral",
  }),
} as const;

export type StatusKind = keyof typeof STATUS_DEFINITIONS;
export type StatusValue<K extends StatusKind> = (typeof STATUS_DEFINITIONS)[K] extends StatusDefinition<infer S> ? S : never;

export function statusLabel<K extends StatusKind>(kind: K, status: StatusValue<K>): string {
  const labels: Record<string, string> = STATUS_DEFINITIONS[kind].labels;
  return labels[status] ?? status;
}

export function statusTone<K extends StatusKind>(kind: K, status: StatusValue<K>): StatusTone {
  const tones: Record<string, StatusTone> = STATUS_DEFINITIONS[kind].tones;
  return tones[status] ?? "neutral";
}

const TONE_VARIANTS = {
  neutral: "muted",
  info: "info",
  success: "success",
  warning: "warning",
  danger: "destructive",
  accent: "ember",
} as const satisfies Record<StatusTone, React.ComponentProps<typeof Badge>["variant"]>;

export interface ToneBadgeProps extends React.ComponentProps<"span"> {
  tone: StatusTone;
  /** Hide the leading dot (for dense tables that already show an icon). */
  hideDot?: boolean;
}

/** A badge in one of the status tones, for statuses that are not enums. */
export function ToneBadge({ tone, hideDot = false, className, children, ...props }: ToneBadgeProps) {
  return (
    <Badge variant={TONE_VARIANTS[tone]} data-tone={tone} className={cn("gap-1.5", className)} {...props}>
      {hideDot ? null : <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />}
      {children}
    </Badge>
  );
}

export type StatusBadgeProps<K extends StatusKind> = {
  kind: K;
  status: StatusValue<K>;
  /** Override the label (rare; prefer the shared label maps). */
  label?: string;
  hideDot?: boolean;
  className?: string;
};

/**
 * Domain status → tone and label: `<StatusBadge kind="proposal" status={p.status} />`.
 * Colour is never the only signal: the label is always visible.
 */
export function StatusBadge<K extends StatusKind>({ kind, status, label, hideDot, className }: StatusBadgeProps<K>) {
  return (
    <ToneBadge tone={statusTone(kind, status)} hideDot={hideDot} className={className}>
      {label ?? statusLabel(kind, status)}
    </ToneBadge>
  );
}
