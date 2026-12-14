import type {
  ContractStatus,
  ContractType,
  DisputeOutcome,
  DisputeReason,
  DisputeStatus,
  MilestonePaymentStatus,
  MilestoneStatus,
  PaymentMode,
  ReviewDirection,
} from "@/lib/domain/enums";
import type { Paginated } from "@/lib/pagination";
import type { ContractTab } from "@/lib/validation/contracts";

/**
 * Contract DTOs (F5) for the project and contract pages. Money is integer
 * paise; dates are ISO strings. Everything here is visible to both parties
 * of the contract (and to a support view of one of them), never to anyone
 * else.
 */

export type ContractPartyRole = "CLIENT" | "FREELANCER";

export interface ContractPartyDTO {
  id: string;
  fullName: string;
  username: string | null;
  avatarUrl: string | null;
  /** The client's company name or the freelancer's headline. */
  subtitle: string | null;
  /** Public profile (freelancers with a public profile), otherwise null. */
  profileHref: string | null;
}

export interface MilestoneProgressDTO {
  /** Milestones that are not cancelled. */
  total: number;
  approved: number;
  submitted: number;
}

export interface ContractListItemDTO {
  id: string;
  title: string;
  status: ContractStatus;
  type: ContractType;
  amount: number;
  paymentMode: PaymentMode;
  otherParty: ContractPartyDTO;
  jobTitle: string | null;
  startDate: string;
  deadline: string | null;
  createdAt: string;
  completedAt: string | null;
  progress: MilestoneProgressDTO;
  /** Sum of approved milestones. */
  approvedAmount: number;
  /** What the viewer should do next, in a few words (null when nothing is waiting on them). */
  nextAction: string | null;
  isDemo: boolean;
}

export type ContractTabCounts = Record<ContractTab, number>;

export interface ContractListDTO extends Paginated<ContractListItemDTO> {
  tab: ContractTab;
  counts: ContractTabCounts;
}

export interface FileRefViewDTO {
  file: string;
  url: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface MilestoneDTO {
  id: string;
  order: number;
  title: string;
  description: string | null;
  amount: number;
  dueDate: string | null;
  status: MilestoneStatus;
  submission: { note: string; links: string[]; files: FileRefViewDTO[]; at: string } | null;
  revisions: { note: string; at: string; byName: string }[];
  approval: { at: string; feedback: string | null } | null;
  payment: {
    status: MilestonePaymentStatus;
    recordedAt: string | null;
    confirmedAt: string | null;
    reference: string | null;
    /** A Razorpay payment for this milestone is waiting for confirmation (RAZORPAY contracts). */
    checkoutPending: boolean;
    /** Refunds of payments made for this milestone through FORGE, oldest first (paise; `full`: the whole payment at once). */
    refunds: { amount: number; at: string; full: boolean }[];
  };
}

export interface ContractEventDTO {
  id: string;
  status: ContractStatus;
  at: string;
  byName: string | null;
  note: string | null;
}

export interface DisputeViewDTO {
  id: string;
  status: DisputeStatus;
  reason: DisputeReason;
  description: string;
  milestone: { id: string; title: string } | null;
  raisedByName: string;
  raisedByViewer: boolean;
  evidence: FileRefViewDTO[];
  resolution: { outcome: DisputeOutcome; note: string; at: string } | null;
  createdAt: string;
}

export interface ReviewViewDTO {
  id: string;
  direction: ReviewDirection;
  rating: number;
  comment: string;
  reviewerName: string;
  createdAt: string;
  isDemo: boolean;
}

export interface ContractPermissionsDTO {
  acceptOffer: boolean;
  declineOffer: boolean;
  withdrawOffer: boolean;
  /** All milestones approved or cancelled and at least one approved. */
  complete: boolean;
  cancel: boolean;
  openDispute: boolean;
  addMilestone: boolean;
  review: boolean;
}

export interface ContractWorkspaceDTO {
  viewerParty: ContractPartyRole;
  contract: {
    id: string;
    title: string;
    terms: string;
    type: ContractType;
    amount: number;
    paymentMode: PaymentMode;
    status: ContractStatus;
    startDate: string;
    deadline: string | null;
    acceptedAt: string | null;
    completedAt: string | null;
    createdAt: string;
    cancellation: { byName: string; byParty: ContractPartyRole | null; reason: string; at: string } | null;
    isDemo: boolean;
    jobId: string;
    jobTitle: string | null;
    proposalId: string;
  };
  client: ContractPartyDTO;
  freelancer: ContractPartyDTO;
  milestones: MilestoneDTO[];
  totals: {
    /** Milestones that are not cancelled. */
    planned: number;
    approved: number;
    /** Approved milestones whose payment is recorded, confirmed or paid through FORGE. */
    settled: number;
    /** Approved milestones with no payment yet. */
    approvedUnpaid: number;
  };
  events: ContractEventDTO[];
  /** The open dispute, otherwise the most recent one (null when there never was one). */
  dispute: DisputeViewDTO | null;
  reviews: {
    mine: ReviewViewDTO | null;
    theirs: ReviewViewDTO | null;
    /** When reviewing closes (completed contracts). */
    windowEndsAt: string | null;
    /** The review period is open now (for both parties). */
    open: boolean;
  };
  can: ContractPermissionsDTO;
  /** Razorpay checkout is open on this server (RAZORPAY-mode contracts). */
  paymentsConfigured: boolean;
}
