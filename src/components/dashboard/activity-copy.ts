import type { StatusTone } from "@/components/shared/status-badge";
import type { ActivityEventDTO, ActivityKind } from "@/server/services/dashboards/types";

/**
 * Wording of the recent activity feed (pure, so every case is testable).
 * Each kind has one possible actor, so the sentence follows from the
 * viewer's role. Demo money is never described as paid (§17): payment events
 * of FORGE's simulated marketplace are worded as simulated, and reviews
 * written there carry the "Sample review" note.
 */

export type DashboardRole = "FREELANCER" | "CLIENT";

export const SAMPLE_REVIEW_NOTE = "Sample review";

export interface ActivityCopy {
  title: string;
  /** The job or contract, with the milestone first for milestone and payment events. */
  description: string;
  tone: StatusTone;
  /** "Sample review" on reviews from FORGE's simulated marketplace. */
  note: typeof SAMPLE_REVIEW_NOTE | null;
}

const REVIEW_KINDS: ReadonlySet<ActivityKind> = new Set(["REVIEW_RECEIVED", "REVIEW_GIVEN"]);

const TONES: Record<ActivityKind, StatusTone> = {
  PROPOSAL_SUBMITTED: "info",
  PROPOSAL_SHORTLISTED: "success",
  PROPOSAL_REJECTED: "neutral",
  PROPOSAL_WITHDRAWN: "neutral",
  INVITATION_SENT: "info",
  OFFER_SENT: "accent",
  OFFER_ACCEPTED: "success",
  OFFER_DECLINED: "neutral",
  OFFER_WITHDRAWN: "neutral",
  CONTRACT_COMPLETED: "success",
  CONTRACT_CANCELLED: "neutral",
  DISPUTE_OPENED: "warning",
  CONTRACT_RESUMED: "info",
  MILESTONE_SUBMITTED: "info",
  MILESTONE_APPROVED: "success",
  MILESTONE_CHANGES_REQUESTED: "warning",
  PAYMENT_PAID_ON_PLATFORM: "success",
  PAYMENT_RECORDED_OFF_PLATFORM: "success",
  PAYMENT_CONFIRMED: "success",
  REVIEW_RECEIVED: "accent",
  REVIEW_GIVEN: "neutral",
  JOB_PUBLISHED: "accent",
};

function stars(rating: number | null): string {
  if (!rating) return "a";
  return `a ${rating}-star`;
}

/** The other party as the subject of a sentence ("Asha Rao", or "Your client" when unknown). */
function who(event: ActivityEventDTO, role: DashboardRole): string {
  return event.counterpartyName ?? (role === "FREELANCER" ? "Your client" : "Your freelancer");
}

/** The other party inside a sentence ("Asha Rao", or "your client" when unknown). */
function whom(event: ActivityEventDTO, role: DashboardRole): string {
  return event.counterpartyName ?? (role === "FREELANCER" ? "your client" : "your freelancer");
}

function freelancerTitle(event: ActivityEventDTO): string {
  const client = who(event, "FREELANCER");
  switch (event.kind) {
    case "PROPOSAL_SUBMITTED":
      return "You sent a proposal";
    case "PROPOSAL_SHORTLISTED":
      return "Your proposal was shortlisted";
    case "PROPOSAL_REJECTED":
      return "Your proposal was not selected";
    case "PROPOSAL_WITHDRAWN":
      return "You withdrew a proposal";
    case "INVITATION_SENT":
      return `${client} invited you to apply`;
    case "OFFER_SENT":
      return `${client} sent you an offer`;
    case "OFFER_ACCEPTED":
      return "You accepted an offer";
    case "OFFER_DECLINED":
      return "You declined an offer";
    case "OFFER_WITHDRAWN":
      return `${client} withdrew an offer`;
    case "MILESTONE_SUBMITTED":
      return "You submitted a milestone for review";
    case "MILESTONE_APPROVED":
      return `${client} approved a milestone`;
    case "MILESTONE_CHANGES_REQUESTED":
      return `${client} asked for changes to a milestone`;
    case "PAYMENT_PAID_ON_PLATFORM":
      return event.isDemo ? "Simulated payment recorded" : `${client} paid a milestone through FORGE`;
    case "PAYMENT_RECORDED_OFF_PLATFORM":
      return event.isDemo ? "Simulated payment recorded" : `${client} recorded a payment made outside FORGE`;
    case "PAYMENT_CONFIRMED":
      return event.isDemo ? "Simulated payment confirmed" : "You confirmed a payment received outside FORGE";
    case "REVIEW_RECEIVED":
      return `${client} left you ${stars(event.rating)} review`;
    case "REVIEW_GIVEN":
      return `You reviewed ${whom(event, "FREELANCER")}`;
    default:
      return sharedTitle(event);
  }
}

function clientTitle(event: ActivityEventDTO): string {
  const freelancer = who(event, "CLIENT");
  const freelancerInSentence = whom(event, "CLIENT");
  switch (event.kind) {
    case "PROPOSAL_SUBMITTED":
      return `${freelancer} sent a proposal`;
    case "PROPOSAL_SHORTLISTED":
      return `You shortlisted ${freelancerInSentence}`;
    case "PROPOSAL_REJECTED":
      return `You marked a proposal from ${freelancerInSentence} as not selected`;
    case "PROPOSAL_WITHDRAWN":
      return `${freelancer} withdrew a proposal`;
    case "INVITATION_SENT":
      return `You invited ${freelancerInSentence} to apply`;
    case "OFFER_SENT":
      return `You sent an offer to ${freelancerInSentence}`;
    case "OFFER_ACCEPTED":
      return `${freelancer} accepted your offer`;
    case "OFFER_DECLINED":
      return `${freelancer} declined your offer`;
    case "OFFER_WITHDRAWN":
      return "You withdrew an offer";
    case "MILESTONE_SUBMITTED":
      return `${freelancer} submitted a milestone for review`;
    case "MILESTONE_APPROVED":
      return "You approved a milestone";
    case "MILESTONE_CHANGES_REQUESTED":
      return "You asked for changes to a milestone";
    case "PAYMENT_PAID_ON_PLATFORM":
      return event.isDemo ? "Simulated payment recorded" : "You paid a milestone through FORGE";
    case "PAYMENT_RECORDED_OFF_PLATFORM":
      return event.isDemo ? "Simulated payment recorded" : "You recorded a payment made outside FORGE";
    case "PAYMENT_CONFIRMED":
      return event.isDemo ? "Simulated payment confirmed" : `${freelancer} confirmed receiving your payment`;
    case "REVIEW_RECEIVED":
      return `${freelancer} left you ${stars(event.rating)} review`;
    case "REVIEW_GIVEN":
      return `You reviewed ${freelancerInSentence}`;
    case "JOB_PUBLISHED":
      return "You published a job";
    default:
      return sharedTitle(event);
  }
}

/** Events that read the same for both parties. */
function sharedTitle(event: ActivityEventDTO): string {
  switch (event.kind) {
    case "CONTRACT_COMPLETED":
      return "Contract completed";
    case "CONTRACT_CANCELLED":
      return "Contract cancelled";
    case "DISPUTE_OPENED":
      return "A dispute was opened";
    case "CONTRACT_RESUMED":
      return "Work resumed after a dispute";
    case "JOB_PUBLISHED":
      return "A job was published";
    default:
      return "Contract updated";
  }
}

export function activityCopy(event: ActivityEventDTO, role: DashboardRole): ActivityCopy {
  const title = role === "FREELANCER" ? freelancerTitle(event) : clientTitle(event);
  const description = event.detail ? `${event.detail} · ${event.subject}` : event.subject;
  const note = event.isDemo && REVIEW_KINDS.has(event.kind) ? SAMPLE_REVIEW_NOTE : null;
  return { title, description, tone: TONES[event.kind], note };
}
