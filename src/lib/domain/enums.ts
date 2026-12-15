/**
 * Domain enums shared by models, validation schemas and UI.
 *
 * Values are persisted in MongoDB: never rename or remove a value without a
 * data migration. Labels are user-facing copy (sentence case).
 * Isomorphic: safe to import from client components.
 */

export function labelOf<T extends string>(map: Record<T, string>, value: T | null | undefined, fallback = "—"): string {
  return value ? map[value] ?? fallback : fallback;
}

// Accounts -----------------------------------------------------------------

export const ROLES = ["SUPER_ADMIN", "ADMIN", "CLIENT", "FREELANCER"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Super admin",
  ADMIN: "Admin",
  CLIENT: "Client",
  FREELANCER: "Freelancer",
};
/** Roles a user may pick during onboarding. */
export const SELF_SERVICE_ROLES = ["FREELANCER", "CLIENT"] as const;
export type SelfServiceRole = (typeof SELF_SERVICE_ROLES)[number];

export const ACCOUNT_STATUSES = ["ACTIVE", "SUSPENDED", "BANNED", "DEACTIVATED"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];
export const ACCOUNT_STATUS_LABELS: Record<AccountStatus, string> = {
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  BANNED: "Banned",
  DEACTIVATED: "Deactivated",
};

// Profiles -----------------------------------------------------------------

export const EXPERIENCE_LEVELS = ["ENTRY", "INTERMEDIATE", "EXPERT"] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];
export const EXPERIENCE_LEVEL_LABELS: Record<ExperienceLevel, string> = {
  ENTRY: "Entry level",
  INTERMEDIATE: "Intermediate",
  EXPERT: "Expert",
};

export const AVAILABILITY_STATUSES = ["AVAILABLE", "LIMITED", "UNAVAILABLE"] as const;
export type AvailabilityStatus = (typeof AVAILABILITY_STATUSES)[number];
export const AVAILABILITY_LABELS: Record<AvailabilityStatus, string> = {
  AVAILABLE: "Available now",
  LIMITED: "Limited availability",
  UNAVAILABLE: "Not available",
};

export const LANGUAGE_PROFICIENCIES = ["BASIC", "CONVERSATIONAL", "FLUENT", "NATIVE"] as const;
export type LanguageProficiency = (typeof LANGUAGE_PROFICIENCIES)[number];
export const LANGUAGE_PROFICIENCY_LABELS: Record<LanguageProficiency, string> = {
  BASIC: "Basic",
  CONVERSATIONAL: "Conversational",
  FLUENT: "Fluent",
  NATIVE: "Native or bilingual",
};

export const PROFILE_VISIBILITIES = ["PUBLIC", "PRIVATE"] as const;
export type ProfileVisibility = (typeof PROFILE_VISIBILITIES)[number];
export const PROFILE_VISIBILITY_LABELS: Record<ProfileVisibility, string> = {
  PUBLIC: "Public",
  PRIVATE: "Private",
};

export const COMPANY_SIZES = ["SOLO", "2_10", "11_50", "51_200", "201_1000", "1000_PLUS"] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];
export const COMPANY_SIZE_LABELS: Record<CompanySize, string> = {
  SOLO: "Just me",
  "2_10": "2–10 people",
  "11_50": "11–50 people",
  "51_200": "51–200 people",
  "201_1000": "201–1,000 people",
  "1000_PLUS": "1,000+ people",
};

// Jobs ---------------------------------------------------------------------

export const BUDGET_TYPES = ["FIXED", "HOURLY"] as const;
export type BudgetType = (typeof BUDGET_TYPES)[number];
export const BUDGET_TYPE_LABELS: Record<BudgetType, string> = { FIXED: "Fixed price", HOURLY: "Hourly" };

export const JOB_DURATIONS = [
  "LESS_THAN_1_MONTH",
  "ONE_TO_THREE_MONTHS",
  "THREE_TO_SIX_MONTHS",
  "MORE_THAN_SIX_MONTHS",
] as const;
export type JobDuration = (typeof JOB_DURATIONS)[number];
export const JOB_DURATION_LABELS: Record<JobDuration, string> = {
  LESS_THAN_1_MONTH: "Less than 1 month",
  ONE_TO_THREE_MONTHS: "1 to 3 months",
  THREE_TO_SIX_MONTHS: "3 to 6 months",
  MORE_THAN_SIX_MONTHS: "More than 6 months",
};

export const ENGAGEMENT_TYPES = ["ONE_TIME", "SHORT_TERM", "LONG_TERM"] as const;
export type EngagementType = (typeof ENGAGEMENT_TYPES)[number];
export const ENGAGEMENT_TYPE_LABELS: Record<EngagementType, string> = {
  ONE_TIME: "One-time project",
  SHORT_TERM: "Short-term",
  LONG_TERM: "Long-term",
};

export const JOB_STATUSES = ["DRAFT", "OPEN", "PAUSED", "CLOSED", "FILLED"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  DRAFT: "Draft",
  OPEN: "Open",
  PAUSED: "Paused",
  CLOSED: "Closed",
  FILLED: "Filled",
};

export const JOB_VISIBILITIES = ["PUBLIC", "INVITE_ONLY"] as const;
export type JobVisibility = (typeof JOB_VISIBILITIES)[number];
export const JOB_VISIBILITY_LABELS: Record<JobVisibility, string> = {
  PUBLIC: "Public",
  INVITE_ONLY: "Invite only",
};

export const MODERATION_STATUSES = ["OK", "FLAGGED", "REMOVED"] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];
export const MODERATION_STATUS_LABELS: Record<ModerationStatus, string> = {
  OK: "OK",
  FLAGGED: "Flagged",
  REMOVED: "Removed",
};

// Proposals and invitations ------------------------------------------------

export const PROPOSAL_STATUSES = ["SUBMITTED", "SHORTLISTED", "ACCEPTED", "REJECTED", "WITHDRAWN"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];
export const PROPOSAL_STATUS_LABELS: Record<ProposalStatus, string> = {
  SUBMITTED: "Submitted",
  SHORTLISTED: "Shortlisted",
  ACCEPTED: "Accepted",
  REJECTED: "Not selected",
  WITHDRAWN: "Withdrawn",
};

export const INVITATION_STATUSES = ["PENDING", "ACCEPTED", "DECLINED", "EXPIRED"] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];
export const INVITATION_STATUS_LABELS: Record<InvitationStatus, string> = {
  PENDING: "Pending",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  EXPIRED: "Expired",
};

// Contracts and milestones -------------------------------------------------

export const CONTRACT_TYPES = ["FIXED", "HOURLY"] as const;
export type ContractType = (typeof CONTRACT_TYPES)[number];
export const CONTRACT_TYPE_LABELS: Record<ContractType, string> = { FIXED: "Fixed price", HOURLY: "Hourly" };

export const CONTRACT_STATUSES = [
  "PENDING_ACCEPTANCE",
  "ACTIVE",
  "COMPLETED",
  "CANCELLED",
  "DECLINED",
  "DISPUTED",
] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];
export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
  PENDING_ACCEPTANCE: "Offer pending",
  ACTIVE: "Active",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  DECLINED: "Offer declined",
  DISPUTED: "In dispute",
};

export const PAYMENT_MODES = ["OFF_PLATFORM", "RAZORPAY"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  OFF_PLATFORM: "Settled directly between client and freelancer",
  RAZORPAY: "Paid through FORGE (Razorpay)",
};

export const MILESTONE_STATUSES = [
  "PENDING",
  "IN_PROGRESS",
  "SUBMITTED",
  "CHANGES_REQUESTED",
  "APPROVED",
  "CANCELLED",
] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];
export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = {
  PENDING: "Not started",
  IN_PROGRESS: "In progress",
  SUBMITTED: "Submitted for review",
  CHANGES_REQUESTED: "Changes requested",
  APPROVED: "Approved",
  CANCELLED: "Cancelled",
};

export const MILESTONE_PAYMENT_STATUSES = [
  "UNPAID",
  "PENDING",
  "PAID_ON_PLATFORM",
  "RECORDED_OFF_PLATFORM",
  "CONFIRMED_OFF_PLATFORM",
] as const;
export type MilestonePaymentStatus = (typeof MILESTONE_PAYMENT_STATUSES)[number];
export const MILESTONE_PAYMENT_STATUS_LABELS: Record<MilestonePaymentStatus, string> = {
  UNPAID: "Unpaid",
  PENDING: "Payment pending",
  PAID_ON_PLATFORM: "Paid through FORGE",
  RECORDED_OFF_PLATFORM: "Recorded as paid outside FORGE",
  CONFIRMED_OFF_PLATFORM: "Paid outside FORGE, receipt confirmed",
};

// Reviews, disputes, reports -----------------------------------------------

export const REVIEW_DIRECTIONS = ["CLIENT_TO_FREELANCER", "FREELANCER_TO_CLIENT"] as const;
export type ReviewDirection = (typeof REVIEW_DIRECTIONS)[number];

export const DISPUTE_REASONS = ["QUALITY", "MISSED_DEADLINE", "NON_PAYMENT", "SCOPE", "COMMUNICATION", "OTHER"] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];
export const DISPUTE_REASON_LABELS: Record<DisputeReason, string> = {
  QUALITY: "Quality of work",
  MISSED_DEADLINE: "Missed deadline",
  NON_PAYMENT: "Payment not received",
  SCOPE: "Disagreement about scope",
  COMMUNICATION: "Communication breakdown",
  OTHER: "Other",
};

export const DISPUTE_STATUSES = ["OPEN", "UNDER_REVIEW", "RESOLVED", "CLOSED"] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];
export const DISPUTE_STATUS_LABELS: Record<DisputeStatus, string> = {
  OPEN: "Open",
  UNDER_REVIEW: "Under review",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

export const DISPUTE_OUTCOMES = ["RESUME_CONTRACT", "COMPLETE_CONTRACT", "CANCEL_CONTRACT"] as const;
export type DisputeOutcome = (typeof DISPUTE_OUTCOMES)[number];
export const DISPUTE_OUTCOME_LABELS: Record<DisputeOutcome, string> = {
  RESUME_CONTRACT: "Resume the contract",
  COMPLETE_CONTRACT: "Mark the contract completed",
  CANCEL_CONTRACT: "Cancel the contract",
};

export const REPORT_TARGET_TYPES = ["USER", "JOB", "PROPOSAL", "MESSAGE", "REVIEW"] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];
export const REPORT_TARGET_TYPE_LABELS: Record<ReportTargetType, string> = {
  USER: "User",
  JOB: "Job",
  PROPOSAL: "Proposal",
  MESSAGE: "Message",
  REVIEW: "Review",
};

export const REPORT_REASONS = ["SPAM", "SCAM", "ABUSE", "INAPPROPRIATE", "IP_VIOLATION", "OTHER"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  SPAM: "Spam",
  SCAM: "Scam or fraud",
  ABUSE: "Harassment or abuse",
  INAPPROPRIATE: "Inappropriate content",
  IP_VIOLATION: "Intellectual property violation",
  OTHER: "Other",
};

export const REPORT_STATUSES = ["OPEN", "ACTIONED", "DISMISSED"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  OPEN: "Open",
  ACTIONED: "Actioned",
  DISMISSED: "Dismissed",
};

// Messaging ----------------------------------------------------------------

export const CONVERSATION_CONTEXT_TYPES = ["PROPOSAL", "CONTRACT", "INVITATION", "DIRECT"] as const;
export type ConversationContextType = (typeof CONVERSATION_CONTEXT_TYPES)[number];

// Payments and billing -----------------------------------------------------

export const TRANSACTION_KINDS = [
  "SUBSCRIPTION_PAYMENT",
  "MILESTONE_PAYMENT",
  "MILESTONE_OFF_PLATFORM_RECORD",
  "WITHDRAWAL_PAYOUT",
  "REFUND",
] as const;
export type TransactionKind = (typeof TRANSACTION_KINDS)[number];
export const TRANSACTION_KIND_LABELS: Record<TransactionKind, string> = {
  SUBSCRIPTION_PAYMENT: "Subscription payment",
  MILESTONE_PAYMENT: "Milestone payment",
  MILESTONE_OFF_PLATFORM_RECORD: "Off-platform payment record",
  WITHDRAWAL_PAYOUT: "Withdrawal payout",
  REFUND: "Refund",
};

export const TRANSACTION_STATUSES = ["CREATED", "PENDING", "CAPTURED", "FAILED", "REFUNDED", "RECORDED"] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];
export const TRANSACTION_STATUS_LABELS: Record<TransactionStatus, string> = {
  CREATED: "Awaiting payment",
  PENDING: "Pending",
  CAPTURED: "Paid",
  FAILED: "Failed",
  REFUNDED: "Refunded",
  RECORDED: "Recorded (not processed by FORGE)",
};

/**
 * Why a captured membership payment was flagged for an admin to review
 * (docs/ARCHITECTURE.md §21). The payment is always recorded and the period it
 * paid for is always granted; the flag only asks a person to look at it.
 */
export const PAYMENT_REVIEW_REASONS = ["SUPERSEDED_CHECKOUT", "EXPIRED_CHECKOUT", "INTRO_LIMIT_REACHED", "OUTSIDE_RENEWAL_WINDOW"] as const;
export type PaymentReviewReason = (typeof PAYMENT_REVIEW_REASONS)[number];
export const PAYMENT_REVIEW_REASON_LABELS: Record<PaymentReviewReason, string> = {
  SUPERSEDED_CHECKOUT: "Paid after a newer checkout replaced it",
  EXPIRED_CHECKOUT: "Paid after the checkout expired",
  INTRO_LIMIT_REACHED: "Introductory price paid after the introductory payments were used",
  OUTSIDE_RENEWAL_WINDOW: "Paid while the membership was already paid beyond the renewal window",
};

export const PAYMENT_PROVIDERS = ["RAZORPAY", "OFF_PLATFORM", "MANUAL"] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export const PAYMENT_ENVIRONMENTS = ["TEST", "LIVE", "NONE"] as const;
export type PaymentEnvironment = (typeof PAYMENT_ENVIRONMENTS)[number];
export const PAYMENT_ENVIRONMENT_LABELS: Record<PaymentEnvironment, string> = {
  TEST: "Test mode",
  LIVE: "Live",
  NONE: "Not processed",
};

/**
 * FORGE membership (docs/ARCHITECTURE.md §18): one membership with two
 * billing periods. There is no free tier and no "Pro"/"Premium" level.
 */
export const SUBSCRIPTION_PLANS = ["MONTHLY", "ANNUAL"] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];
export const SUBSCRIPTION_PLAN_LABELS: Record<SubscriptionPlan, string> = {
  MONTHLY: "Monthly membership",
  ANNUAL: "Annual membership",
};

/**
 * Stored status of a membership record (§8). PENDING/FAILED: created at the
 * first checkout and never activated; ACTIVE: a paid or granted period is
 * running; EXPIRED: ended, refunded or revoked (`endedReason` says which).
 * Cancelling only sets `cancelAtPeriodEnd`; it is not a status.
 */
export const SUBSCRIPTION_STATUSES = ["PENDING", "ACTIVE", "EXPIRED", "FAILED"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  PENDING: "Awaiting payment",
  ACTIVE: "Active",
  /** The same word as MEMBERSHIP_STATUS_LABELS.EXPIRED, so the console names the ended state one way. */
  EXPIRED: "Expired",
  FAILED: "Payment failed",
};

/** What funded a membership: a server-verified payment or a Super Admin grant (never revenue). */
export const SUBSCRIPTION_SOURCES = ["PAYMENT", "COMPLIMENTARY"] as const;
export type SubscriptionSource = (typeof SUBSCRIPTION_SOURCES)[number];
export const SUBSCRIPTION_SOURCE_LABELS: Record<SubscriptionSource, string> = {
  PAYMENT: "Paid",
  COMPLIMENTARY: "Complimentary",
};

export const SUBSCRIPTION_ENDED_REASONS = ["EXPIRED", "REFUNDED", "REVOKED"] as const;
export type SubscriptionEndedReason = (typeof SUBSCRIPTION_ENDED_REASONS)[number];
export const SUBSCRIPTION_ENDED_REASON_LABELS: Record<SubscriptionEndedReason, string> = {
  EXPIRED: "Paid period ended",
  REFUNDED: "Refunded",
  REVOKED: "Revoked by FORGE",
};

/**
 * Membership status as computed for a user by `getMembership()` (§18).
 * STAFF, DEMO and ACTIVE have access; the others do not.
 */
export const MEMBERSHIP_STATUSES = ["STAFF", "DEMO", "ACTIVE", "PENDING", "FAILED", "EXPIRED", "NONE"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];
export const MEMBERSHIP_STATUS_LABELS: Record<MembershipStatus, string> = {
  STAFF: "Staff account",
  DEMO: "Sample account",
  ACTIVE: "Active",
  PENDING: "Payment pending",
  FAILED: "Payment failed",
  EXPIRED: "Expired",
  NONE: "No membership",
};

export const INVOICE_STATUSES = ["PAID", "VOID"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const WITHDRAWAL_STATUSES = ["REQUESTED", "APPROVED", "PAID", "REJECTED", "CANCELLED"] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];
export const WITHDRAWAL_STATUS_LABELS: Record<WithdrawalStatus, string> = {
  REQUESTED: "Requested",
  APPROVED: "Approved",
  PAID: "Paid out",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

export const WITHDRAWAL_METHODS = ["UPI", "BANK_TRANSFER"] as const;
export type WithdrawalMethod = (typeof WITHDRAWAL_METHODS)[number];
export const WITHDRAWAL_METHOD_LABELS: Record<WithdrawalMethod, string> = {
  UPI: "UPI",
  BANK_TRANSFER: "Bank transfer",
};

export const WEBHOOK_EVENT_STATUSES = ["PROCESSED", "IGNORED", "FAILED"] as const;
export type WebhookEventStatus = (typeof WEBHOOK_EVENT_STATUSES)[number];

// Platform -----------------------------------------------------------------

export const ANNOUNCEMENT_AUDIENCES = ["ALL", "FREELANCERS", "CLIENTS"] as const;
export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number];
export const ANNOUNCEMENT_AUDIENCE_LABELS: Record<AnnouncementAudience, string> = {
  ALL: "Everyone",
  FREELANCERS: "Freelancers",
  CLIENTS: "Clients",
};

export const ANNOUNCEMENT_LEVELS = ["INFO", "WARNING"] as const;
export type AnnouncementLevel = (typeof ANNOUNCEMENT_LEVELS)[number];

export const DEMO_BATCH_STATUSES = ["SEEDING", "COMPLETE", "FAILED", "RESET"] as const;
export type DemoBatchStatus = (typeof DEMO_BATCH_STATUSES)[number];
export const DEMO_BATCH_KINDS = ["SEED", "GENERATE"] as const;
export type DemoBatchKind = (typeof DEMO_BATCH_KINDS)[number];

export const CONTACT_TOPICS = ["GENERAL", "SUPPORT", "BILLING", "PARTNERSHIP", "PRESS"] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];
export const CONTACT_TOPIC_LABELS: Record<ContactTopic, string> = {
  GENERAL: "General question",
  SUPPORT: "Account or technical support",
  BILLING: "Billing",
  PARTNERSHIP: "Partnerships",
  PRESS: "Press",
};
export const CONTACT_STATUSES = ["NEW", "HANDLED"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

// Notifications and email --------------------------------------------------

export const NOTIFICATION_TYPES = [
  "PROPOSAL_RECEIVED",
  "PROPOSAL_SHORTLISTED",
  "PROPOSAL_ACCEPTED",
  "PROPOSAL_REJECTED",
  "PROPOSAL_WITHDRAWN",
  "INVITATION_RECEIVED",
  "INVITATION_RESPONDED",
  "CONTRACT_OFFERED",
  "CONTRACT_ACCEPTED",
  "CONTRACT_DECLINED",
  "CONTRACT_COMPLETED",
  "CONTRACT_CANCELLED",
  "MILESTONE_SUBMITTED",
  "MILESTONE_APPROVED",
  "MILESTONE_CHANGES_REQUESTED",
  "PAYMENT_RECORDED",
  "PAYMENT_CONFIRMED",
  "PAYMENT_RECEIVED",
  "SUBSCRIPTION_ACTIVATED",
  "SUBSCRIPTION_EXPIRING",
  "SUBSCRIPTION_EXPIRED",
  "PAYMENT_FAILED",
  "REVIEW_RECEIVED",
  "DISPUTE_OPENED",
  "DISPUTE_UPDATED",
  "DISPUTE_RESOLVED",
  "MESSAGE_RECEIVED",
  "WITHDRAWAL_UPDATED",
  "ACCOUNT_UPDATED",
  "ANNOUNCEMENT",
  "SYSTEM",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/**
 * Email categories. AUTH, ACCOUNT, BILLING and SYSTEM are transactional and
 * always sent (except to demo/.invalid addresses). MESSAGES, PROPOSALS and
 * CONTRACTS respect the matching user notification preference.
 */
export const EMAIL_CATEGORIES = [
  "AUTH",
  "ACCOUNT",
  "MESSAGES",
  "PROPOSALS",
  "CONTRACTS",
  "BILLING",
  "CONTACT",
  "SYSTEM",
] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];

export const EMAIL_STATUSES = ["QUEUED", "SENT", "FAILED", "SKIPPED"] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

export const EMAIL_TRANSPORTS = ["outbox", "resend", "smtp"] as const;
export type EmailTransport = (typeof EMAIL_TRANSPORTS)[number];

// Files --------------------------------------------------------------------

export const UPLOAD_PURPOSES = [
  "AVATAR",
  "PORTFOLIO_IMAGE",
  "JOB_ATTACHMENT",
  "PROPOSAL_ATTACHMENT",
  "MESSAGE_ATTACHMENT",
  "DELIVERABLE",
  "DISPUTE_EVIDENCE",
  "COMPANY_LOGO",
] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

export const FILE_VISIBILITIES = ["PUBLIC", "PRIVATE"] as const;
export type FileVisibility = (typeof FILE_VISIBILITIES)[number];

// Added by the data layer (append-only) -------------------------------------

export const CURRENCIES = ["INR"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const REVIEW_DIRECTION_LABELS: Record<ReviewDirection, string> = {
  CLIENT_TO_FREELANCER: "Client's review of the freelancer",
  FREELANCER_TO_CLIENT: "Freelancer's review of the client",
};

export const CONVERSATION_CONTEXT_TYPE_LABELS: Record<ConversationContextType, string> = {
  PROPOSAL: "Proposal",
  CONTRACT: "Contract",
  INVITATION: "Invitation",
  DIRECT: "Direct message",
};

/** USER messages have a sender; SYSTEM messages are posted by FORGE (sender null). */
export const MESSAGE_KINDS = ["USER", "SYSTEM"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const PAYMENT_PROVIDER_LABELS: Record<PaymentProvider, string> = {
  RAZORPAY: "Razorpay",
  OFF_PLATFORM: "Off-platform",
  MANUAL: "Manual",
};

/** Invoices exist only for processed payments, so NONE is not an option. */
export const INVOICE_ENVIRONMENTS = ["TEST", "LIVE"] as const;
export type InvoiceEnvironment = (typeof INVOICE_ENVIRONMENTS)[number];

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  PAID: "Paid",
  VOID: "Void",
};

export const WEBHOOK_PROVIDERS = ["RAZORPAY"] as const;
export type WebhookProvider = (typeof WEBHOOK_PROVIDERS)[number];

export const WEBHOOK_EVENT_STATUS_LABELS: Record<WebhookEventStatus, string> = {
  PROCESSED: "Processed",
  IGNORED: "Ignored",
  FAILED: "Failed",
};

export const ANNOUNCEMENT_LEVEL_LABELS: Record<AnnouncementLevel, string> = {
  INFO: "Information",
  WARNING: "Warning",
};

export const DEMO_BATCH_STATUS_LABELS: Record<DemoBatchStatus, string> = {
  SEEDING: "Seeding",
  COMPLETE: "Complete",
  FAILED: "Failed",
  RESET: "Reset",
};

export const DEMO_BATCH_KIND_LABELS: Record<DemoBatchKind, string> = {
  SEED: "Initial seed",
  GENERATE: "Generated batch",
};

export const CONTACT_STATUS_LABELS: Record<ContactStatus, string> = {
  NEW: "New",
  HANDLED: "Handled",
};
