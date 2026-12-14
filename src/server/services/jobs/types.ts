import type {
  BudgetType,
  EngagementType,
  ExperienceLevel,
  InvitationStatus,
  JobDuration,
  JobStatus,
  JobVisibility,
  ModerationStatus,
  ProposalStatus,
} from "@/lib/domain/enums";
import type { ClientJobTab } from "@/lib/validation/jobs";
import type { FileRefDTO } from "@/server/storage";

/**
 * Job DTOs for the client's job management screens (F4). Money is integer
 * paise; dates are ISO strings.
 */

/** Counts returned by `retireUserListings` (F3 self-deactivation, F8 suspension and bans). */
export interface RetireListingsResult {
  jobsPaused: number;
  jobsClosed: number;
  proposalsWithdrawn: number;
  invitationsDeclined: number;
  invitationsExpired: number;
}

export interface ClientJobListItemDTO {
  id: string;
  slug: string;
  title: string;
  status: JobStatus;
  visibility: JobVisibility;
  moderationStatus: ModerationStatus;
  budgetType: BudgetType;
  budgetMin: number;
  budgetMax: number;
  proposalCount: number;
  hiredCount: number;
  freelancersNeeded: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  closedAt: string | null;
  isDemo: boolean;
}

export type ClientJobTabCounts = Record<ClientJobTab, number>;

export interface JobTaxonomyRefDTO {
  id: string;
  name: string;
}

export interface ClientJobDetailDTO extends ClientJobListItemDTO {
  description: string;
  category: JobTaxonomyRefDTO | null;
  skills: JobTaxonomyRefDTO[];
  experienceLevel: ExperienceLevel;
  duration: JobDuration;
  engagement: EngagementType;
  attachments: FileRefDTO[];
  viewCount: number;
  moderationReason: string | null;
  /** Proposals by status (withdrawn ones included, so the filter can show them). */
  proposalsByStatus: Record<ProposalStatus, number>;
  invitationsSent: number;
  canDelete: boolean;
  canEdit: boolean;
}

/** Values for the job form, budgets in rupees as text (the form's input shape). */
export interface JobFormDefaults {
  title: string;
  description: string;
  categoryId: string;
  skillIds: string[];
  budgetType: BudgetType;
  budgetMin: string;
  budgetMax: string;
  experienceLevel: ExperienceLevel;
  duration: JobDuration;
  engagement: EngagementType;
  freelancersNeeded: string;
  visibility: JobVisibility;
  attachmentIds: string[];
}

export interface JobEditDTO {
  id: string;
  slug: string;
  title: string;
  status: JobStatus;
  isDemo: boolean;
  /** Draft, open or paused, and not removed by moderators. */
  canEdit: boolean;
  /** Budget type is locked once the job has proposals. */
  hasProposals: boolean;
  values: JobFormDefaults;
  attachments: FileRefDTO[];
}

export interface JobFormOptionsDTO {
  categories: { id: string; name: string }[];
  skills: { id: string; name: string; categoryId: string; categoryName: string }[];
}

/** A freelancer the client can invite from the job page. */
export interface InviteCandidateDTO {
  id: string;
  fullName: string;
  username: string | null;
  avatarUrl: string | null;
  headline: string | null;
  country: string | null;
  hourlyRate: number;
  ratingAvg: number;
  ratingCount: number;
  jobsCompleted: number;
  skills: string[];
  matchedSkills: number;
  invitationStatus: InvitationStatus | null;
  proposalStatus: ProposalStatus | null;
}

/** Whether the viewer may open (publish or reopen) one more job, for the form's notice. */
export interface OpenJobAllowanceDTO {
  hasAccess: boolean;
  openJobsCount: number;
  openJobsLimit: number;
  canOpen: boolean;
}
