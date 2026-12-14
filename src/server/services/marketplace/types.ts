import type {
  AvailabilityStatus,
  BudgetType,
  EngagementType,
  ExperienceLevel,
  JobDuration,
  JobStatus,
  JobVisibility,
  LanguageProficiency,
  ModerationStatus,
  ProposalStatus,
} from "@/lib/domain/enums";
import type { Paginated } from "@/lib/pagination";

/**
 * Marketplace DTOs (docs/ARCHITECTURE.md §22). Plain, serializable objects:
 * ids are strings, dates ISO strings, money integer paise. F1, F4 and F9
 * render `JobCardDTO` and `FreelancerCardDTO` with F2's cards.
 *
 * `isPro` is part of the §22 card contract but FORGE has no paid tier and no
 * paid ranking (§18): it is always false and never rendered.
 */

export interface TaxonomyRefDTO {
  id: string;
  name: string;
  slug: string;
}

export interface JobCardDTO {
  id: string;
  slug: string;
  title: string;
  /** First ~220 characters of the description, cut at a word boundary. */
  excerpt: string;
  budgetType: BudgetType;
  budgetMin: number;
  budgetMax: number;
  currency: "INR";
  experienceLevel: ExperienceLevel;
  duration: JobDuration;
  engagement: EngagementType;
  status: JobStatus;
  category: TaxonomyRefDTO;
  skills: TaxonomyRefDTO[];
  proposalCount: number;
  publishedAt: string | null;
  isDemo: boolean;
  client: {
    id: string;
    displayName: string;
    country: string | null;
    ratingAvg: number;
    ratingCount: number;
    isPro: boolean;
  };
}

export interface FreelancerCardDTO {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
  headline: string;
  hourlyRate: number;
  currency: "INR";
  ratingAvg: number;
  ratingCount: number;
  jobsCompleted: number;
  /** At most 6. */
  skills: TaxonomyRefDTO[];
  country: string | null;
  availability: AvailabilityStatus;
  isPro: boolean;
  isDemo: boolean;
}

// Job detail ---------------------------------------------------------------------

export interface JobAttachmentDTO {
  fileId: string;
  /** `/api/files/<key>`: the files API checks access on every download (§20). */
  url: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface JobClientDTO {
  id: string;
  /** Company name when set, otherwise the client's name. */
  displayName: string;
  fullName: string;
  companyName: string | null;
  avatarUrl: string | null;
  logoUrl: string | null;
  city: string | null;
  country: string | null;
  ratingAvg: number;
  ratingCount: number;
  /** Published jobs of this client that are not deleted. */
  jobsPosted: number;
  /** Contracts this client started (accepted offers). */
  hires: number;
  memberSince: string;
}

export interface JobDetailDTO {
  id: string;
  slug: string;
  title: string;
  description: string;
  excerpt: string;
  budgetType: BudgetType;
  budgetMin: number;
  budgetMax: number;
  currency: "INR";
  experienceLevel: ExperienceLevel;
  duration: JobDuration;
  engagement: EngagementType;
  freelancersNeeded: number;
  hiredCount: number;
  status: JobStatus;
  visibility: JobVisibility;
  moderation: { status: ModerationStatus; reason: string | null };
  /** Soft-deleted by its client (only the owner and admins can still open it). */
  deleted: boolean;
  category: TaxonomyRefDTO;
  skills: TaxonomyRefDTO[];
  attachments: JobAttachmentDTO[];
  proposalCount: number;
  publishedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  isDemo: boolean;
  client: JobClientDTO;
}

/** What the job page needs to know about the person looking at it. */
export interface JobViewerStateDTO {
  isOwner: boolean;
  isAdmin: boolean;
  /** The viewer's own proposal for this job (freelancers), any status. */
  proposal: { id: string; status: ProposalStatus } | null;
  /** The viewer has an invitation to this job (freelancers). */
  invited: boolean;
  saved: boolean;
}

export interface JobPageDTO {
  job: JobDetailDTO;
  viewerState: JobViewerStateDTO;
  /** Up to 4 open jobs in the same category or with overlapping skills. */
  related: JobCardDTO[];
}

// Recommendations and saved jobs ---------------------------------------------------

export interface RecommendedJobsPage extends Paginated<JobCardDTO> {
  /**
   * `profile`: ranked by overlap with the freelancer's skills and primary
   * category. `recent`: the profile has no skills or category yet, so the
   * newest jobs are shown instead.
   */
  basis: "profile" | "recent";
}

export interface SavedJobDTO {
  id: string;
  savedAt: string;
  jobId: string;
  /** The job as it is now; null when it no longer exists or was removed. */
  job: JobCardDTO | null;
  /** The job page can be opened (not paused, removed, deleted or hidden). */
  viewable: boolean;
}

// Public freelancer profile ----------------------------------------------------------

export type LastActiveBucket = "TODAY" | "THIS_WEEK" | "THIS_MONTH" | "EARLIER";

export interface PortfolioItemDTO {
  id: string;
  title: string;
  description: string;
  images: { url: string; name: string; mimeType: string }[];
  link: string | null;
  completedAt: string | null;
  category: TaxonomyRefDTO | null;
  skills: TaxonomyRefDTO[];
}

export interface PublicReviewDTO {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  /** Written in a demo contract: shown with the "Sample review" caption (§17). */
  isDemo: boolean;
  reviewer: { id: string; fullName: string; avatarUrl: string | null };
  contract: { id: string; title: string } | null;
}

export interface PublicFreelancerProfileDTO {
  user: {
    id: string;
    username: string;
    fullName: string;
    avatarUrl: string | null;
    memberSince: string;
  };
  profile: {
    headline: string;
    bio: string;
    hourlyRate: number;
    currency: "INR";
    experienceLevel: ExperienceLevel | null;
    yearsExperience: number;
    availability: AvailabilityStatus;
    location: { city: string | null; country: string | null };
    category: TaxonomyRefDTO | null;
    skills: TaxonomyRefDTO[];
    languages: { name: string; proficiency: LanguageProficiency }[];
    education: { school: string; degree: string | null; from: number | null; to: number | null }[];
    certifications: { name: string; issuer: string | null; year: number | null }[];
    links: { website: string | null; github: string | null; linkedin: string | null; portfolio: string | null };
  };
  portfolio: PortfolioItemDTO[];
  /** First page of reviews from clients, newest first. */
  reviews: Paginated<PublicReviewDTO>;
  stats: {
    ratingAvg: number;
    ratingCount: number;
    jobsCompleted: number;
    memberSince: string;
    lastActive: LastActiveBucket | null;
  };
  /** Sample profile from the demo dataset: the page shows a discreet "Sample profile" note (§17). */
  isDemo: boolean;
  isOwner: boolean;
  /**
   * Why other members cannot see this profile (only its owner and admins
   * get here): PRIVATE visibility, an account that is not active, or demo
   * data while demo mode is off. Null for a normally visible profile.
   */
  restriction: "PRIVATE" | "INACTIVE" | "DEMO_HIDDEN" | null;
}
