import type { BudgetType, InvitationStatus, JobStatus, JobVisibility, ProposalStatus } from "@/lib/domain/enums";
import type { FileRefDTO } from "@/server/storage";

/**
 * Proposal DTOs (F4). `ProposalHireDTO` is the cross-domain contract the hire
 * form (F5) reads (docs/ARCHITECTURE.md §22); the others feed F4's own pages.
 * Money is integer paise; dates are ISO strings.
 */

export interface ProposalHireDTO {
  proposal: { id: string; status: ProposalStatus; coverLetter: string; bidAmount: number; bidType: BudgetType; deliveryDays: number };
  job: { id: string; slug: string; title: string; budgetType: BudgetType; budgetMin: number; budgetMax: number; status: JobStatus };
  freelancer: { id: string; fullName: string; username: string | null; avatarUrl: string | null; headline: string | null };
  isDemo: boolean;
}

export interface ProposalStatusEventDTO {
  status: ProposalStatus;
  at: string;
}

export interface PortfolioRefDTO {
  id: string;
  title: string;
  imageUrl: string | null;
  link: string | null;
  /** False when the freelancer has since removed the project. */
  available: boolean;
}

/** The freelancer as the client sees them next to a proposal. */
export interface ApplicantFreelancerDTO {
  id: string;
  fullName: string;
  username: string | null;
  avatarUrl: string | null;
  headline: string | null;
  country: string | null;
  ratingAvg: number;
  ratingCount: number;
  jobsCompleted: number;
  /** Profile is public and the account active, so the profile page can be linked. */
  profileVisible: boolean;
}

/** One row of a job's applicant list (client view). */
export interface ApplicantDTO {
  id: string;
  jobId: string;
  status: ProposalStatus;
  bidAmount: number;
  bidType: BudgetType;
  deliveryDays: number;
  coverLetterExcerpt: string;
  submittedAt: string;
  updatedAt: string;
  freelancer: ApplicantFreelancerDTO;
  /** Job skills the freelancer lists on their profile. */
  skillMatch: { matched: number; total: number; names: string[] };
  hasNote: boolean;
  invited: boolean;
  contractId: string | null;
  isDemo: boolean;
}

/** Everything the proposal drawer on /client/jobs/[id] shows. */
export interface ProposalReviewDTO extends ApplicantDTO {
  coverLetter: string;
  portfolio: PortfolioRefDTO[];
  attachments: FileRefDTO[];
  clientNote: string | null;
  history: ProposalStatusEventDTO[];
  job: { id: string; slug: string; title: string; status: JobStatus; budgetType: BudgetType; budgetMin: number; budgetMax: number };
}

/** A row of /client/applications (all applicants across the client's jobs). */
export interface ClientApplicationDTO extends ApplicantDTO {
  job: { id: string; slug: string; title: string; status: JobStatus };
}

export interface ProposalClientDTO {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  country: string | null;
  ratingAvg: number;
  ratingCount: number;
  jobsPosted: number;
  hires: number;
  memberSince: string;
}

export interface ProposalJobRefDTO {
  id: string;
  slug: string;
  title: string;
  status: JobStatus;
  visibility: JobVisibility;
  budgetType: BudgetType;
  budgetMin: number;
  budgetMax: number;
  /** The listing is still visible at /jobs/[slug]. */
  listed: boolean;
}

/** A row of /dashboard/applications (freelancer view). */
export interface FreelancerProposalListItemDTO {
  id: string;
  status: ProposalStatus;
  bidAmount: number;
  bidType: BudgetType;
  deliveryDays: number;
  submittedAt: string;
  updatedAt: string;
  job: ProposalJobRefDTO;
  clientName: string;
  clientId: string;
  contractId: string | null;
  isDemo: boolean;
}

/** /dashboard/applications/[id] (freelancer view; the client's private note is never included). */
export interface FreelancerProposalDetailDTO extends FreelancerProposalListItemDTO {
  coverLetter: string;
  portfolio: PortfolioRefDTO[];
  attachments: FileRefDTO[];
  history: ProposalStatusEventDTO[];
  client: ProposalClientDTO;
  invitationId: string | null;
  canEdit: boolean;
  canWithdraw: boolean;
}

export interface PortfolioOptionDTO {
  id: string;
  title: string;
  imageUrl: string | null;
}

export type ApplyBlockReason =
  | "NOT_FREELANCER"
  | "OWN_JOB"
  | "NOT_OPEN"
  | "DEMO_LISTING"
  | "REAL_LISTING"
  | "INVITE_ONLY"
  | "ALREADY_APPLIED"
  | "EMAIL_UNVERIFIED"
  | "LIMIT_REACHED";

export interface ApplyJobSummaryDTO {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  status: JobStatus;
  visibility: JobVisibility;
  budgetType: BudgetType;
  budgetMin: number;
  budgetMax: number;
  categoryName: string | null;
  skills: { id: string; name: string }[];
  clientName: string;
  publishedAt: string | null;
  isDemo: boolean;
}

/** What /jobs/[slug]/apply needs: the job, why applying is blocked (if it is) and the form data. */
export interface ApplyContextDTO {
  job: ApplyJobSummaryDTO;
  block: ApplyBlockReason | null;
  /** The viewer's existing proposal for this job (any status). */
  existingProposal: { id: string; status: ProposalStatus } | null;
  /** A withdrawn proposal is reused when the freelancer applies again. */
  reapplying: boolean;
  invitation: { id: string; status: InvitationStatus; message: string | null } | null;
  usage: { used: number; limit: number; hasAccess: boolean } | null;
  portfolio: PortfolioOptionDTO[];
  /** Values from the withdrawn proposal when re-applying, otherwise null. */
  previous: { coverLetter: string; bidAmount: number; deliveryDays: number; portfolioRefs: string[]; attachments: FileRefDTO[] } | null;
}
