import "server-only";
import type { Types } from "mongoose";
import type {
  AvailabilityStatus,
  BudgetType,
  CompanySize,
  ContractStatus,
  EngagementType,
  ExperienceLevel,
  InvitationStatus,
  JobDuration,
  JobStatus,
  LanguageProficiency,
  MessageKind,
  MilestonePaymentStatus,
  MilestoneStatus,
  NotificationType,
  ProfileVisibility,
  ProposalStatus,
  ReviewDirection,
  SubscriptionEndedReason,
  SubscriptionPlan,
  SubscriptionStatus,
  TransactionKind,
  TransactionStatus,
} from "@/lib/domain/enums";
import type { CategoryContent, JobTemplate } from "./content";
import type { IndustryProfile } from "./content/companies";
import type { RegionKey } from "./content/people";
import type { TaxonomyCategory, TaxonomySkill } from "./taxonomy";

/**
 * The in-memory demo world the generator builds before anything is written.
 * Records point at each other directly; ids are assigned once every
 * timestamp is final (`assignIds`), then `documents.ts` turns the world into
 * plain MongoDB documents.
 */

interface WorldRecord {
  id: Types.ObjectId | null;
  createdAt: Date;
}

export interface WorldUserBase extends WorldRecord {
  key: string;
  fullName: string;
  firstName: string;
  email: string;
  username: string;
  region: RegionKey;
  city: string;
  country: string;
  lastActiveAt: Date;
  /** A labelled showcase account (created through Better Auth, id fixed up front). */
  showcase: boolean;
  /** A user from an earlier batch (generate): referenced, never written. */
  existing: boolean;
  subscription: WorldSubscription | null;
}

export interface WorldFreelancer extends WorldUserBase {
  role: "FREELANCER";
  profileId: Types.ObjectId | null;
  category: TaxonomyCategory;
  content: CategoryContent;
  level: ExperienceLevel;
  years: number;
  /** Paise per hour. */
  rate: number;
  skills: TaxonomySkill[];
  /** The role the headline and bio name ("Penetration tester"); unset for a profile that already existed. */
  profession?: string;
  headline: string;
  bio: string;
  languages: { name: string; proficiency: LanguageProficiency }[];
  education: { school: string; degree: string | null; from: number | null; to: number | null }[];
  certifications: { name: string; issuer: string | null; year: number | null }[];
  availability: AvailabilityStatus;
  visibility: ProfileVisibility;
  portfolio: WorldPortfolio[];
  /** Proposals per Asia/Kolkata month ("2026-03"), for the member limit. */
  proposalsByMonth: Map<string, number>;
}

export interface WorldClient extends WorldUserBase {
  role: "CLIENT";
  profileId: Types.ObjectId | null;
  companyName: string;
  companySize: CompanySize;
  industry: IndustryProfile;
  description: string;
  categories: TaxonomyCategory[];
  typicalBudget: { minMinor: number; maxMinor: number } | null;
  preferredExperience: ExperienceLevel | null;
  /** What other people see: the company name, or the person's name for individuals. */
  displayName: string;
}

export type WorldUser = WorldFreelancer | WorldClient;

export interface WorldPortfolio extends WorldRecord {
  freelancer: WorldFreelancer;
  title: string;
  description: string;
  category: TaxonomyCategory;
  skills: TaxonomySkill[];
  completedAt: Date;
}

export interface WorldJob extends WorldRecord {
  index: number;
  client: WorldClient;
  category: TaxonomyCategory;
  content: CategoryContent;
  template: JobTemplate;
  title: string;
  slug: string;
  description: string;
  scope: string[];
  deliverables: string[];
  /** What the client asks of the freelancer (a subset of the template's; none that ask for experience on an entry-level job). */
  requirements: string[];
  skills: TaxonomySkill[];
  budgetType: BudgetType;
  budgetMin: number;
  budgetMax: number;
  experienceLevel: ExperienceLevel;
  duration: JobDuration;
  engagement: EngagementType;
  freelancersNeeded: number;
  status: JobStatus;
  publishedAt: Date;
  closedAt: Date | null;
  /** When an OPEN job stopped taking proposals (PAUSED) — not stored, bounds proposal times. */
  pausedAt: Date | null;
  updatedAt: Date;
  viewCount: number;
  proposals: WorldProposal[];
  contracts: WorldContract[];
  invitations: WorldInvitation[];
}

export interface StatusChange<S extends string> {
  status: S;
  at: Date;
  by: WorldUser | null;
  note?: string | null;
}

export interface WorldProposal extends WorldRecord {
  job: WorldJob;
  freelancer: WorldFreelancer;
  status: ProposalStatus;
  history: StatusChange<ProposalStatus>[];
  coverLetter: string;
  bidAmount: number;
  deliveryDays: number;
  portfolioRefs: WorldPortfolio[];
  clientNote: string | null;
  invitation: WorldInvitation | null;
  contract: WorldContract | null;
  updatedAt: Date;
}

export interface WorldInvitation extends WorldRecord {
  job: WorldJob;
  freelancer: WorldFreelancer;
  message: string | null;
  status: InvitationStatus;
  respondedAt: Date | null;
  expiresAt: Date;
  updatedAt: Date;
}

export interface WorldContract extends WorldRecord {
  job: WorldJob;
  proposal: WorldProposal;
  client: WorldClient;
  freelancer: WorldFreelancer;
  title: string;
  terms: string;
  type: BudgetType;
  amount: number;
  startDate: Date;
  deadline: Date | null;
  status: ContractStatus;
  history: StatusChange<ContractStatus>[];
  acceptedAt: Date | null;
  completedAt: Date | null;
  /** DECLINED: when the freelancer declined the offer. */
  declinedAt: Date | null;
  cancellation: { by: WorldUser; reason: string; at: Date } | null;
  declineReason: string | null;
  milestones: WorldMilestone[];
  reviews: WorldReview[];
  updatedAt: Date;
}

export interface WorldMilestone extends WorldRecord {
  contract: WorldContract;
  order: number;
  title: string;
  description: string;
  amount: number;
  dueDate: Date | null;
  status: MilestoneStatus;
  startedAt: Date | null;
  submission: { note: string; at: Date } | null;
  revisions: { note: string; at: Date }[];
  approval: { at: Date; feedback: string | null } | null;
  cancelledAt: Date | null;
  payment: {
    status: MilestonePaymentStatus;
    recordedAt: Date | null;
    confirmedAt: Date | null;
    reference: string | null;
    transaction: WorldTransaction | null;
  };
  updatedAt: Date;
}

export interface WorldReview extends WorldRecord {
  contract: WorldContract;
  reviewer: WorldUser;
  reviewee: WorldUser;
  direction: ReviewDirection;
  rating: 1 | 2 | 3 | 4 | 5;
  comment: string;
}

export interface WorldTransaction extends WorldRecord {
  kind: TransactionKind;
  user: WorldUser;
  counterparty: WorldUser | null;
  amount: number;
  status: TransactionStatus;
  provider: "MANUAL" | "OFF_PLATFORM";
  subscription: WorldSubscription | null;
  contract: WorldContract | null;
  milestone: WorldMilestone | null;
  notes: string | null;
  membership: { plan: SubscriptionPlan; introApplied: boolean } | null;
  capturedAt: Date | null;
}

export interface WorldSubscription extends WorldRecord {
  user: WorldUser;
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  endedReason: SubscriptionEndedReason | null;
  priceApplied: number;
  introApplied: boolean;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  cancelledAt: Date | null;
  periodsPaid: number;
  introPeriodsUsed: number;
  transactions: WorldTransaction[];
  updatedAt: Date;
}

export interface WorldSavedJob extends WorldRecord {
  user: WorldFreelancer;
  job: WorldJob;
}

export interface WorldConversation extends WorldRecord {
  client: WorldClient;
  freelancer: WorldFreelancer;
  type: "PROPOSAL" | "CONTRACT";
  job: WorldJob;
  proposal: WorldProposal;
  contract: WorldContract | null;
  messages: WorldMessage[];
  reads: { user: WorldUser; lastReadAt: Date }[];
  unread: { user: WorldUser; count: number }[];
  updatedAt: Date;
}

export interface WorldMessage extends WorldRecord {
  conversation: WorldConversation;
  kind: MessageKind;
  sender: WorldUser | null;
  body: string;
}

export interface WorldNotification extends WorldRecord {
  user: WorldUser;
  type: NotificationType;
  title: string;
  body: string;
  /** Built once ids exist. */
  link: () => string;
  data: () => Record<string, string>;
  readAt: Date | null;
  /** Read state fixed by another rule (message notifications follow the conversation). */
  readFixed: boolean;
}

export interface World {
  batchId: string;
  anchor: Date;
  clients: WorldClient[];
  freelancers: WorldFreelancer[];
  /** Users of earlier batches referenced by a generated batch. */
  existingClients: WorldClient[];
  existingFreelancers: WorldFreelancer[];
  jobs: WorldJob[];
  proposals: WorldProposal[];
  invitations: WorldInvitation[];
  contracts: WorldContract[];
  milestones: WorldMilestone[];
  reviews: WorldReview[];
  transactions: WorldTransaction[];
  subscriptions: WorldSubscription[];
  savedJobs: WorldSavedJob[];
  conversations: WorldConversation[];
  messages: WorldMessage[];
  notifications: WorldNotification[];
}

export function requireId(record: { id: Types.ObjectId | null }): Types.ObjectId {
  if (!record.id) throw new Error("demo world: a record has no id yet");
  return record.id;
}
