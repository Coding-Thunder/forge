import type { BudgetType, InvitationStatus, JobStatus, JobVisibility, ProposalStatus } from "@/lib/domain/enums";

/** Invitation DTOs (F4). Dates are ISO strings; money is integer paise. */

/** An invitation as the freelancer sees it on /dashboard/invitations. */
export interface FreelancerInvitationDTO {
  id: string;
  /** Effective status: a pending invitation past its expiry reads as EXPIRED. */
  status: InvitationStatus;
  message: string | null;
  createdAt: string;
  expiresAt: string;
  respondedAt: string | null;
  job: {
    id: string;
    slug: string;
    title: string;
    status: JobStatus;
    visibility: JobVisibility;
    budgetType: BudgetType;
    budgetMin: number;
    budgetMax: number;
    /** Open and not removed: the freelancer can still apply. */
    acceptingProposals: boolean;
  };
  client: { id: string; displayName: string; avatarUrl: string | null; country: string | null };
  /** The freelancer's proposal for the job, once they applied. */
  proposal: { id: string; status: ProposalStatus } | null;
  isDemo: boolean;
}

/** One of the client's open jobs in the "Invite to job" dialog. */
export interface InvitableJobDTO {
  id: string;
  title: string;
  visibility: JobVisibility;
  /** Why this job can't be offered to the freelancer, or null when it can. */
  unavailableReason: "INVITED" | "APPLIED" | null;
}

export interface InviteDialogDTO {
  jobs: InvitableJobDTO[];
  /** The client and the freelancer are in different data realms (demo versus real). */
  realmMismatch: boolean;
  /** The freelancer can't be invited (inactive account or private profile). */
  freelancerUnavailable: boolean;
}

export interface RespondToInvitationResult {
  invitationId: string;
  status: InvitationStatus;
  /** Where to continue after accepting: the job's apply page. */
  applyHref: string | null;
}
