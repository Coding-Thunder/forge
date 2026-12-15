import "server-only";
import type { Types } from "mongoose";
import { WELCOME_STEP } from "@/lib/validation/onboarding";
import type { ClientProfileAttrs } from "@/server/models/client-profile";
import type { ContractAttrs } from "@/server/models/contract";
import type { ConversationAttrs } from "@/server/models/conversation";
import type { FreelancerProfileAttrs } from "@/server/models/freelancer-profile";
import type { JobAttrs } from "@/server/models/job";
import type { JobInvitationAttrs } from "@/server/models/job-invitation";
import type { MessageAttrs } from "@/server/models/message";
import type { MilestoneAttrs } from "@/server/models/milestone";
import type { NotificationAttrs } from "@/server/models/notification";
import type { PortfolioProjectAttrs } from "@/server/models/portfolio-project";
import type { ProposalAttrs } from "@/server/models/proposal";
import type { ReviewAttrs } from "@/server/models/review";
import type { SavedJobAttrs } from "@/server/models/saved-job";
import type { SubscriptionAttrs } from "@/server/models/subscription";
import type { TransactionAttrs } from "@/server/models/transaction";
import { DEFAULT_NOTIFICATION_PREFS, type UserAttrs } from "@/server/models/user";
import { messagePreview, participantKeyFor } from "@/server/services/messaging/keys";
import { scoreClientProfile, scoreFreelancerProfile } from "@/server/services/profile/completion";
import { addMs, maxDate, MINUTE_MS } from "../time";
import {
  requireId,
  type World,
  type WorldClient,
  type WorldContract,
  type WorldConversation,
  type WorldFreelancer,
  type WorldJob,
  type WorldTransaction,
  type WorldUser,
} from "../world";

/**
 * Turns the in-memory world into plain documents, one list per collection,
 * with every denormalised counter computed from the records themselves:
 * proposal and hire counts on jobs, ratings, completed jobs, jobs posted and
 * hires on profiles, conversation previews and unread counts. Every document
 * carries `isDemo: true` and the batch id.
 */

export type Doc<T> = T & { _id: Types.ObjectId };

export interface DemoDocuments {
  users: Doc<UserAttrs>[];
  freelancerProfiles: Doc<FreelancerProfileAttrs>[];
  clientProfiles: Doc<ClientProfileAttrs>[];
  portfolioProjects: Doc<PortfolioProjectAttrs>[];
  subscriptions: Doc<SubscriptionAttrs>[];
  transactions: Doc<TransactionAttrs>[];
  jobs: Doc<JobAttrs>[];
  jobInvitations: Doc<JobInvitationAttrs>[];
  proposals: Doc<ProposalAttrs>[];
  savedJobs: Doc<SavedJobAttrs>[];
  contracts: Doc<ContractAttrs>[];
  milestones: Doc<MilestoneAttrs>[];
  reviews: Doc<ReviewAttrs>[];
  conversations: Doc<ConversationAttrs>[];
  messages: Doc<MessageAttrs>[];
  notifications: Doc<NotificationAttrs>[];
}

/** Collections in insert order (referenced documents first). */
export const DEMO_DOCUMENT_ORDER = [
  "users",
  "freelancerProfiles",
  "clientProfiles",
  "portfolioProjects",
  "subscriptions",
  "transactions",
  "jobs",
  "jobInvitations",
  "proposals",
  "savedJobs",
  "contracts",
  "milestones",
  "reviews",
  "conversations",
  "messages",
  "notifications",
] as const satisfies readonly (keyof DemoDocuments)[];

/** Changes to accounts that already exist: the showcase accounts (created through Better Auth) and, for generated batches, earlier demo clients. */
export interface ExistingUserUpdates {
  /** Fields to set on showcase users (they were inserted by Better Auth before the batch was built). */
  showcase: { id: Types.ObjectId; set: Partial<UserAttrs> }[];
  /** Jobs posted by demo clients of earlier batches (added to their profile counter). */
  jobsPostedByExistingClient: Map<string, number>;
}

export interface BuiltDocuments {
  documents: DemoDocuments;
  existing: ExistingUserUpdates;
}

export interface BuildDocumentsOptions {
  /**
   * Mark every account's email address as verified (default true: the
   * development seed). The production marketplace seed passes false, so no
   * sample account claims a verified identity (owner decision 2026-12-15);
   * profile completion is then scored as the app scores an unverified email.
   */
  markEmailsVerified?: boolean;
  /**
   * Leave education and certifications empty. The catalogue names real
   * institutions and issuers, so the production marketplace seed passes true:
   * no sample person holds a degree or certificate from a real organisation
   * (owner decision 2026-12-15). Profile completion is scored without them.
   */
  omitCredentials?: boolean;
}

const PROFILE_DELAY_MS = 3 * MINUTE_MS;
const ONBOARDING_DELAY_MS = 9 * MINUTE_MS;

function id(record: { id: Types.ObjectId | null }): Types.ObjectId {
  return requireId(record);
}

function idOrNull(record: { id: Types.ObjectId | null } | null | undefined): Types.ObjectId | null {
  return record ? requireId(record) : null;
}

interface RatingTotals {
  sum: number;
  count: number;
}

interface UserTotals {
  rating: RatingTotals;
  jobsCompleted: number;
  jobsPosted: number;
  hires: number;
  /** Latest thing the person did (their own actions only). */
  lastAction: Date;
}

function totalsFor(map: Map<WorldUser, UserTotals>, user: WorldUser): UserTotals {
  let totals = map.get(user);
  if (!totals) {
    totals = { rating: { sum: 0, count: 0 }, jobsCompleted: 0, jobsPosted: 0, hires: 0, lastAction: user.createdAt };
    map.set(user, totals);
  }
  return totals;
}

function collectTotals(world: World): Map<WorldUser, UserTotals> {
  const totals = new Map<WorldUser, UserTotals>();
  const touch = (user: WorldUser | null | undefined, at: Date | null | undefined) => {
    if (!user || !at) return;
    const entry = totalsFor(totals, user);
    if (at.getTime() > entry.lastAction.getTime()) entry.lastAction = at;
  };
  for (const job of world.jobs) {
    totalsFor(totals, job.client).jobsPosted += 1;
    touch(job.client, job.publishedAt);
    touch(job.client, job.closedAt);
  }
  for (const proposal of world.proposals) {
    for (const change of proposal.history) touch(change.by, change.at);
  }
  for (const invitation of world.invitations) {
    touch(invitation.job.client, invitation.createdAt);
    if (invitation.status === "DECLINED") touch(invitation.freelancer, invitation.respondedAt);
  }
  for (const contract of world.contracts) {
    for (const change of contract.history) touch(change.by, change.at);
    if (contract.acceptedAt) totalsFor(totals, contract.client).hires += 1;
    if (contract.status === "COMPLETED") totalsFor(totals, contract.freelancer).jobsCompleted += 1;
    for (const milestone of contract.milestones) {
      touch(contract.freelancer, milestone.submission?.at);
      touch(contract.client, milestone.approval?.at);
      touch(contract.client, milestone.payment.recordedAt);
      touch(contract.freelancer, milestone.payment.confirmedAt);
    }
    for (const review of contract.reviews) {
      const rating = totalsFor(totals, review.reviewee).rating;
      rating.sum += review.rating;
      rating.count += 1;
      touch(review.reviewer, review.createdAt);
    }
  }
  for (const message of world.messages) touch(message.sender, message.createdAt);
  for (const saved of world.savedJobs) touch(saved.user, saved.createdAt);
  for (const project of world.freelancers.flatMap((freelancer) => freelancer.portfolio)) touch(project.freelancer, project.createdAt);
  for (const subscription of world.subscriptions) touch(subscription.user, subscription.createdAt);
  return totals;
}

function average(rating: RatingTotals): number {
  return rating.count > 0 ? rating.sum / rating.count : 0;
}

function freelancerCompletion(freelancer: WorldFreelancer, emailVerified: boolean, omitCredentials: boolean): number {
  return scoreFreelancerProfile({
    avatar: null,
    emailVerified,
    headline: freelancer.headline,
    bio: freelancer.bio,
    skillsCount: freelancer.skills.length,
    hourlyRate: freelancer.rate,
    languagesCount: freelancer.languages.length,
    portfolioCount: freelancer.portfolio.length,
    educationCount: omitCredentials ? 0 : freelancer.education.length,
    certificationsCount: omitCredentials ? 0 : freelancer.certifications.length,
  }).percent;
}

function clientCompletion(client: WorldClient, emailVerified: boolean): number {
  return scoreClientProfile({
    avatar: null,
    logo: null,
    emailVerified,
    companyName: client.companyName,
    description: client.description,
    website: null,
    industry: client.industry.name,
    hiringPreferences: {
      categoriesCount: client.categories.length,
      hasTypicalBudget: client.typicalBudget !== null,
      hasPreferredExperience: client.preferredExperience !== null,
    },
  }).percent;
}

function userFields(user: WorldUser, totals: UserTotals | undefined, batchId: string, profileCompletion: number, emailVerified: boolean): Doc<UserAttrs> {
  const lastActiveAt = maxDate(user.lastActiveAt, totals?.lastAction ?? user.createdAt);
  return {
    _id: id(user),
    fullName: user.fullName,
    email: user.email,
    emailVerified,
    avatar: null,
    username: user.username,
    role: user.role,
    status: "ACTIVE",
    statusReason: null,
    authProviders: user.showcase ? ["credential"] : [],
    lastActiveAt,
    profileCompletion,
    subscription: idOrNull(user.subscription),
    onboarding: { step: WELCOME_STEP, completedAt: addMs(user.createdAt, ONBOARDING_DELAY_MS) },
    notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
    isShowcase: user.showcase,
    isDemo: true,
    demoBatchId: batchId,
    deletedAt: null,
    createdAt: user.createdAt,
    updatedAt: lastActiveAt,
  };
}

function transactionDoc(transaction: WorldTransaction, batchId: string): Doc<TransactionAttrs> {
  return {
    _id: id(transaction),
    user: id(transaction.user),
    counterparty: idOrNull(transaction.counterparty),
    kind: transaction.kind,
    amount: transaction.amount,
    currency: "INR",
    status: transaction.status,
    provider: transaction.provider,
    environment: "NONE",
    signatureVerifiedAt: null,
    capturedAt: transaction.capturedAt,
    failureReason: null,
    refs: {
      subscription: idOrNull(transaction.subscription),
      invoice: null,
      contract: idOrNull(transaction.contract),
      milestone: idOrNull(transaction.milestone),
      withdrawal: null,
    },
    notes: transaction.notes,
    membership: transaction.membership,
    breakdown: null,
    refundOf: null,
    isDemo: true,
    demoBatchId: batchId,
    createdAt: transaction.createdAt,
    updatedAt: transaction.createdAt,
  };
}

function jobDoc(job: WorldJob, batchId: string): Doc<JobAttrs> {
  const hiredCount = job.contracts.filter((contract) => contract.acceptedAt !== null).length;
  return {
    _id: id(job),
    title: job.title,
    slug: job.slug,
    description: job.description,
    category: job.category.id,
    skills: job.skills.map((skill) => skill.id),
    budgetType: job.budgetType,
    budgetMin: job.budgetMin,
    budgetMax: job.budgetMax,
    currency: "INR",
    experienceLevel: job.experienceLevel,
    duration: job.duration,
    engagement: job.engagement,
    freelancersNeeded: job.freelancersNeeded,
    hiredCount,
    attachments: [],
    client: id(job.client),
    status: job.status,
    visibility: "PUBLIC",
    moderation: { status: "OK", reason: null, by: null, at: null },
    proposalCount: job.proposals.filter((proposal) => proposal.status !== "WITHDRAWN").length,
    viewCount: job.viewCount,
    publishedAt: job.publishedAt,
    closedAt: job.closedAt,
    isDemo: true,
    demoBatchId: batchId,
    deletedAt: null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

function contractDoc(contract: WorldContract, batchId: string): Doc<ContractAttrs> {
  return {
    _id: id(contract),
    job: id(contract.job),
    proposal: id(contract.proposal),
    client: id(contract.client),
    freelancer: id(contract.freelancer),
    title: contract.title,
    terms: contract.terms,
    type: contract.type,
    amount: contract.amount,
    currency: "INR",
    paymentMode: "OFF_PLATFORM",
    startDate: contract.startDate,
    deadline: contract.deadline,
    status: contract.status,
    statusHistory: contract.history.map((change) => ({ status: change.status, at: change.at, by: idOrNull(change.by), note: change.note ?? null })),
    acceptedAt: contract.acceptedAt,
    completedAt: contract.completedAt,
    cancellation: contract.cancellation ? { by: id(contract.cancellation.by), reason: contract.cancellation.reason, at: contract.cancellation.at } : null,
    reviewsEnabledAt: contract.completedAt,
    isDemo: true,
    demoBatchId: batchId,
    createdAt: contract.createdAt,
    updatedAt: contract.updatedAt,
  };
}

function conversationDoc(conversation: WorldConversation, batchId: string): Doc<ConversationAttrs> {
  const clientId = id(conversation.client);
  const freelancerId = id(conversation.freelancer);
  const jobId = id(conversation.job);
  const proposalId = id(conversation.proposal);
  const contractId = idOrNull(conversation.contract);
  const last = conversation.messages[conversation.messages.length - 1];
  return {
    _id: id(conversation),
    participants: [clientId, freelancerId],
    participantKey: participantKeyFor([clientId.toHexString(), freelancerId.toHexString()], {
      type: conversation.type,
      jobId: jobId.toHexString(),
      proposalId: proposalId.toHexString(),
      contractId: contractId ? contractId.toHexString() : null,
    }),
    context: { type: conversation.type, job: jobId, proposal: proposalId, contract: contractId },
    lastMessage: last ? { body: messagePreview(last.body), sender: idOrNull(last.sender), at: last.createdAt } : null,
    lastMessageAt: last?.createdAt ?? conversation.createdAt,
    reads: conversation.reads.map((read) => ({ user: id(read.user), lastReadAt: read.lastReadAt })),
    unread: conversation.unread.map((entry) => ({ user: id(entry.user), count: entry.count })),
    isDemo: true,
    demoBatchId: batchId,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
  };
}

export function buildDocuments(world: World, options: BuildDocumentsOptions = {}): BuiltDocuments {
  const batchId = world.batchId;
  const emailVerified = options.markEmailsVerified ?? true;
  const omitCredentials = options.omitCredentials ?? false;
  const totals = collectTotals(world);
  const demo = { isDemo: true, demoBatchId: batchId } as const;
  const documents: DemoDocuments = {
    users: [],
    freelancerProfiles: [],
    clientProfiles: [],
    portfolioProjects: [],
    subscriptions: [],
    transactions: [],
    jobs: [],
    jobInvitations: [],
    proposals: [],
    savedJobs: [],
    contracts: [],
    milestones: [],
    reviews: [],
    conversations: [],
    messages: [],
    notifications: [],
  };
  const existing: ExistingUserUpdates = { showcase: [], jobsPostedByExistingClient: new Map() };

  const addUser = (user: WorldUser, completion: number) => {
    const fields = userFields(user, totals.get(user), batchId, completion, emailVerified);
    if (!user.showcase) {
      documents.users.push(fields);
      return;
    }
    const { _id: userId, ...set } = fields;
    existing.showcase.push({ id: userId, set });
  };

  for (const freelancer of world.freelancers) {
    const userTotals = totals.get(freelancer);
    const profileCreatedAt = addMs(freelancer.createdAt, PROFILE_DELAY_MS);
    addUser(freelancer, freelancerCompletion(freelancer, emailVerified, omitCredentials));
    const rating = userTotals?.rating ?? { sum: 0, count: 0 };
    documents.freelancerProfiles.push({
      _id: id({ id: freelancer.profileId }),
      user: id(freelancer),
      headline: freelancer.headline,
      bio: freelancer.bio,
      hourlyRate: freelancer.rate,
      primaryCategory: freelancer.category.id,
      skills: freelancer.skills.map((skill) => skill.id),
      experienceLevel: freelancer.level,
      yearsExperience: freelancer.years,
      location: { city: freelancer.city, country: freelancer.country },
      languages: freelancer.languages.map((language) => ({ ...language })),
      availability: freelancer.availability,
      education: omitCredentials ? [] : freelancer.education.map((entry) => ({ ...entry })),
      certifications: omitCredentials ? [] : freelancer.certifications.map((entry) => ({ ...entry })),
      links: { website: null, github: null, linkedin: null, portfolio: null },
      visibility: freelancer.visibility,
      ratingAvg: average(rating),
      ratingCount: rating.count,
      jobsCompleted: userTotals?.jobsCompleted ?? 0,
      ...demo,
      createdAt: profileCreatedAt,
      updatedAt: maxDate(profileCreatedAt, ...freelancer.portfolio.map((project) => project.createdAt)),
    });
    for (const project of freelancer.portfolio) {
      documents.portfolioProjects.push({
        _id: id(project),
        freelancer: id(freelancer),
        title: project.title,
        description: project.description,
        category: project.category.id,
        skills: project.skills.map((skill) => skill.id),
        images: [],
        link: null,
        completedAt: project.completedAt,
        ...demo,
        deletedAt: null,
        createdAt: project.createdAt,
        updatedAt: project.createdAt,
      });
    }
  }

  for (const client of world.clients) {
    const userTotals = totals.get(client);
    const profileCreatedAt = addMs(client.createdAt, PROFILE_DELAY_MS);
    addUser(client, clientCompletion(client, emailVerified));
    const rating = userTotals?.rating ?? { sum: 0, count: 0 };
    documents.clientProfiles.push({
      _id: id({ id: client.profileId }),
      user: id(client),
      companyName: client.companyName,
      companySize: client.companySize,
      industry: client.industry.name,
      website: null,
      description: client.description,
      location: { city: client.city, country: client.country },
      logo: null,
      hiringPreferences: {
        categories: client.categories.map((category) => category.id),
        typicalBudget: client.typicalBudget ? { ...client.typicalBudget } : null,
        preferredExperience: client.preferredExperience,
      },
      ratingAvg: average(rating),
      ratingCount: rating.count,
      jobsPosted: userTotals?.jobsPosted ?? 0,
      hires: userTotals?.hires ?? 0,
      ...demo,
      createdAt: profileCreatedAt,
      updatedAt: profileCreatedAt,
    });
  }

  for (const client of world.existingClients) {
    const posted = totals.get(client)?.jobsPosted ?? 0;
    if (posted > 0) existing.jobsPostedByExistingClient.set(id(client).toHexString(), posted);
  }

  for (const subscription of world.subscriptions) {
    const last = subscription.transactions[subscription.transactions.length - 1];
    documents.subscriptions.push({
      _id: id(subscription),
      user: id(subscription.user),
      plan: subscription.plan,
      source: "PAYMENT",
      environment: "NONE",
      priceApplied: subscription.priceApplied,
      introApplied: subscription.introApplied,
      status: subscription.status,
      endedReason: subscription.endedReason,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      cancelledAt: subscription.cancelledAt,
      periodsPaid: subscription.periodsPaid,
      introPeriodsUsed: subscription.introPeriodsUsed,
      lastTransaction: idOrNull(last),
      grantedBy: null,
      grantNote: null,
      revokedAt: null,
      revokedBy: null,
      renewalReminderFor: null,
      ...demo,
      createdAt: subscription.createdAt,
      updatedAt: subscription.updatedAt,
    });
  }

  for (const transaction of world.transactions) documents.transactions.push(transactionDoc(transaction, batchId));
  for (const job of world.jobs) documents.jobs.push(jobDoc(job, batchId));

  for (const invitation of world.invitations) {
    documents.jobInvitations.push({
      _id: id(invitation),
      job: id(invitation.job),
      client: id(invitation.job.client),
      freelancer: id(invitation.freelancer),
      message: invitation.message,
      status: invitation.status,
      respondedAt: invitation.respondedAt,
      expiresAt: invitation.expiresAt,
      ...demo,
      createdAt: invitation.createdAt,
      updatedAt: invitation.updatedAt,
    });
  }

  for (const proposal of world.proposals) {
    documents.proposals.push({
      _id: id(proposal),
      job: id(proposal.job),
      freelancer: id(proposal.freelancer),
      client: id(proposal.job.client),
      coverLetter: proposal.coverLetter,
      bidAmount: proposal.bidAmount,
      bidType: proposal.job.budgetType,
      deliveryDays: proposal.deliveryDays,
      portfolioRefs: proposal.portfolioRefs.map((project) => id(project)),
      attachments: [],
      status: proposal.status,
      statusHistory: proposal.history.map((change) => ({ status: change.status, at: change.at, by: id(change.by ?? proposal.freelancer) })),
      clientNote: proposal.clientNote,
      invitation: idOrNull(proposal.invitation),
      contract: idOrNull(proposal.contract),
      ...demo,
      createdAt: proposal.createdAt,
      updatedAt: proposal.updatedAt,
    });
  }

  for (const saved of world.savedJobs) {
    documents.savedJobs.push({ _id: id(saved), user: id(saved.user), job: id(saved.job), ...demo, createdAt: saved.createdAt, updatedAt: saved.createdAt });
  }

  for (const contract of world.contracts) {
    documents.contracts.push(contractDoc(contract, batchId));
    for (const milestone of contract.milestones) {
      documents.milestones.push({
        _id: id(milestone),
        contract: id(contract),
        order: milestone.order,
        title: milestone.title,
        description: milestone.description,
        amount: milestone.amount,
        dueDate: milestone.dueDate,
        status: milestone.status,
        submission: milestone.submission ? { note: milestone.submission.note, links: [], files: [], at: milestone.submission.at } : null,
        revisions: milestone.revisions.map((revision) => ({ note: revision.note, at: revision.at, by: id(contract.client) })),
        approval: milestone.approval ? { at: milestone.approval.at, by: id(contract.client), feedback: milestone.approval.feedback } : null,
        payment: {
          status: milestone.payment.status,
          transaction: idOrNull(milestone.payment.transaction),
          recordedAt: milestone.payment.recordedAt,
          confirmedAt: milestone.payment.confirmedAt,
          reference: milestone.payment.reference,
        },
        ...demo,
        createdAt: milestone.createdAt,
        updatedAt: milestone.updatedAt,
      });
    }
    for (const review of contract.reviews) {
      documents.reviews.push({
        _id: id(review),
        contract: id(contract),
        reviewer: id(review.reviewer),
        reviewee: id(review.reviewee),
        direction: review.direction,
        rating: review.rating,
        comment: review.comment,
        ...demo,
        deletedAt: null,
        createdAt: review.createdAt,
        updatedAt: review.createdAt,
      });
    }
  }

  for (const conversation of world.conversations) documents.conversations.push(conversationDoc(conversation, batchId));
  for (const message of world.messages) {
    documents.messages.push({
      _id: id(message),
      conversation: id(message.conversation),
      kind: message.kind,
      sender: idOrNull(message.sender),
      body: message.body,
      attachments: [],
      ...demo,
      deletedAt: null,
      createdAt: message.createdAt,
      updatedAt: message.createdAt,
    });
  }
  for (const entry of world.notifications) {
    documents.notifications.push({
      _id: id(entry),
      user: id(entry.user),
      type: entry.type,
      title: entry.title,
      body: entry.body,
      link: entry.link(),
      readAt: entry.readAt,
      data: entry.data(),
      ...demo,
      createdAt: entry.createdAt,
      updatedAt: entry.readAt ?? entry.createdAt,
    });
  }
  return { documents, existing };
}

/** Number of documents per collection. */
export function documentCounts(documents: DemoDocuments): Record<string, number> {
  return Object.fromEntries(DEMO_DOCUMENT_ORDER.map((name) => [name, documents[name].length]));
}
