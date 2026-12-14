import "server-only";
import mongoose, { type Types } from "mongoose";
import { pluralize } from "@/lib/format";
import { connectDB } from "@/server/db/connect";
import { CategoryModel } from "@/server/models/category";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { ConversationModel } from "@/server/models/conversation";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { InvoiceModel } from "@/server/models/invoice";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { MessageModel } from "@/server/models/message";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ProposalModel } from "@/server/models/proposal";
import { ReviewModel } from "@/server/models/review";
import { SavedJobModel } from "@/server/models/saved-job";
import { SkillModel } from "@/server/models/skill";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { messagePreview } from "@/server/services/messaging/keys";
import { isStale } from "./batches";
import { DEMO_RECORD_NOTE } from "./build/memberships";
import { DEMO_EMAIL_DOMAIN } from "./build/people";
import { countDemoDocuments, DEMO_COLLECTIONS } from "./collections";
import type { IntegrityCheck, IntegrityReport } from "./types";

/**
 * Read-only integrity checks of the demo data set (`pnpm demo:verify` and
 * the admin page). Each check lists a few examples when it fails. Event
 * timestamps are compared; planned dates (deadlines, due dates, period ends,
 * invitation expiry) may lie in the future.
 */

const EXAMPLES = 5;
const YEAR_MS = 366 * 24 * 60 * 60 * 1000;
const SKEW_MS = 60 * 1000;
const RATING_TOLERANCE = 1e-6;

type Id = Types.ObjectId;

class Findings {
  private problems: string[] = [];
  private total = 0;

  add(problem: string): void {
    this.total += 1;
    if (this.problems.length < EXAMPLES) this.problems.push(problem);
  }

  result(name: string, okDetails: string): IntegrityCheck {
    if (this.total === 0) return { name, passed: true, details: okDetails };
    const more = this.total > this.problems.length ? ` (and ${this.total - this.problems.length} more)` : "";
    return { name, passed: false, details: `${this.total} problem${this.total === 1 ? "" : "s"}: ${this.problems.join("; ")}${more}` };
  }
}

const hex = (id: Id | null | undefined): string | null => (id ? id.toHexString() : null);
const time = (date: Date | null | undefined): number | null => (date instanceof Date ? date.getTime() : null);

async function demoIds(model: { collection: mongoose.Collection }): Promise<Set<string>> {
  const rows = await model.collection.find({ isDemo: true }, { projection: { _id: 1 } }).toArray();
  return new Set(rows.map((row) => String(row._id)));
}

async function existingIds(model: { collection: mongoose.Collection }, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const objectIds = ids.filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id));
  const rows = await model.collection.find({ _id: { $in: objectIds } }, { projection: { _id: 1 } }).toArray();
  return new Set(rows.map((row) => String(row._id)));
}

async function loadSnapshot() {
  const demo = { isDemo: true };
  const [batches, users, freelancerProfiles, clientProfiles, portfolio, jobs, proposals, invitations, savedJobs, contracts, milestones, reviews, conversations, messages, notifications, subscriptions, transactions] =
    await Promise.all([
      DemoMetadataModel.find({}).lean(),
      UserModel.find(demo).select({ email: 1, role: 1, createdAt: 1, isShowcase: 1, authProviders: 1, subscription: 1, demoBatchId: 1, lastActiveAt: 1 }).lean(),
      FreelancerProfileModel.find(demo).select({ user: 1, primaryCategory: 1, skills: 1, ratingAvg: 1, ratingCount: 1, jobsCompleted: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      ClientProfileModel.find(demo).select({ user: 1, ratingAvg: 1, ratingCount: 1, jobsPosted: 1, hires: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      PortfolioProjectModel.find(demo).select({ freelancer: 1, category: 1, skills: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      JobModel.find(demo).select({ client: 1, category: 1, skills: 1, status: 1, freelancersNeeded: 1, hiredCount: 1, proposalCount: 1, publishedAt: 1, closedAt: 1, createdAt: 1, deletedAt: 1, demoBatchId: 1 }).lean(),
      ProposalModel.find(demo).select({ job: 1, freelancer: 1, client: 1, status: 1, statusHistory: 1, contract: 1, invitation: 1, portfolioRefs: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      JobInvitationModel.find(demo).select({ job: 1, client: 1, freelancer: 1, status: 1, respondedAt: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      SavedJobModel.find(demo).select({ user: 1, job: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      ContractModel.find(demo).select({ job: 1, proposal: 1, client: 1, freelancer: 1, status: 1, statusHistory: 1, acceptedAt: 1, completedAt: 1, cancellation: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      MilestoneModel.find(demo).select({ contract: 1, status: 1, submission: 1, approval: 1, revisions: 1, payment: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      ReviewModel.find({ ...demo, deletedAt: null }).select({ contract: 1, reviewer: 1, reviewee: 1, direction: 1, rating: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      ConversationModel.find(demo).select({ participants: 1, context: 1, lastMessage: 1, lastMessageAt: 1, reads: 1, unread: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      MessageModel.find({ ...demo, deletedAt: null }).select({ conversation: 1, kind: 1, sender: 1, body: 1, attachments: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      NotificationModel.find(demo).select({ user: 1, link: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      SubscriptionModel.find(demo).select({ user: 1, source: 1, environment: 1, lastTransaction: 1, createdAt: 1, demoBatchId: 1 }).lean(),
      TransactionModel.find(demo).select({ user: 1, counterparty: 1, kind: 1, provider: 1, environment: 1, notes: 1, refs: 1, createdAt: 1, demoBatchId: 1 }).lean(),
    ]);
  return { batches, users, freelancerProfiles, clientProfiles, portfolio, jobs, proposals, invitations, savedJobs, contracts, milestones, reviews, conversations, messages, notifications, subscriptions, transactions };
}

type Snapshot = Awaited<ReturnType<typeof loadSnapshot>>;

function checkBatches(snapshot: Snapshot): IntegrityCheck {
  const findings = new Findings();
  const known = new Set(snapshot.batches.filter((batch) => batch.status === "COMPLETE" || batch.status === "SEEDING").map((batch) => batch.batchId));
  for (const batch of snapshot.batches) if (isStale(batch)) findings.add(`batch ${batch.batchId} stopped while seeding`);
  const lists: [string, { demoBatchId?: string | null }[]][] = [
    ["users", snapshot.users],
    ["jobs", snapshot.jobs],
    ["proposals", snapshot.proposals],
    ["contracts", snapshot.contracts],
    ["messages", snapshot.messages],
    ["notifications", snapshot.notifications],
    ["transactions", snapshot.transactions],
  ];
  for (const [name, rows] of lists) {
    for (const row of rows) if (row.demoBatchId && !known.has(row.demoBatchId)) findings.add(`${name} record from unknown or finished batch ${row.demoBatchId}`);
  }
  return findings.result(
    "Demo batches",
    `${pluralize(snapshot.batches.length, "batch", "batches")} recorded; every demo record belongs to a complete batch or to showcase activity.`,
  );
}

interface Reference {
  from: string;
  field: string;
  ids: (Id | null | undefined)[];
  target: "users" | "jobs" | "proposals" | "jobInvitations" | "contracts" | "milestones" | "conversations" | "subscriptions" | "transactions" | "portfolioProjects";
}

const TARGET_MODELS = {
  users: UserModel,
  jobs: JobModel,
  proposals: ProposalModel,
  jobInvitations: JobInvitationModel,
  contracts: ContractModel,
  milestones: MilestoneModel,
  conversations: ConversationModel,
  subscriptions: SubscriptionModel,
  transactions: TransactionModel,
  portfolioProjects: PortfolioProjectModel,
} as const;

function referencesOf(snapshot: Snapshot): Reference[] {
  const refs: Reference[] = [];
  const add = (from: string, field: string, target: Reference["target"], ids: (Id | null | undefined)[]) => refs.push({ from, field, target, ids });
  add("users", "subscription", "subscriptions", snapshot.users.map((row) => row.subscription));
  add("freelancerProfiles", "user", "users", snapshot.freelancerProfiles.map((row) => row.user));
  add("clientProfiles", "user", "users", snapshot.clientProfiles.map((row) => row.user));
  add("portfolioProjects", "freelancer", "users", snapshot.portfolio.map((row) => row.freelancer));
  add("jobs", "client", "users", snapshot.jobs.map((row) => row.client));
  add("proposals", "job", "jobs", snapshot.proposals.map((row) => row.job));
  add("proposals", "freelancer", "users", snapshot.proposals.map((row) => row.freelancer));
  add("proposals", "client", "users", snapshot.proposals.map((row) => row.client));
  add("proposals", "contract", "contracts", snapshot.proposals.map((row) => row.contract));
  add("proposals", "invitation", "jobInvitations", snapshot.proposals.map((row) => row.invitation));
  add("proposals", "portfolioRefs", "portfolioProjects", snapshot.proposals.flatMap((row) => row.portfolioRefs));
  add("jobInvitations", "job", "jobs", snapshot.invitations.map((row) => row.job));
  add("jobInvitations", "client", "users", snapshot.invitations.map((row) => row.client));
  add("jobInvitations", "freelancer", "users", snapshot.invitations.map((row) => row.freelancer));
  add("savedJobs", "user", "users", snapshot.savedJobs.map((row) => row.user));
  add("savedJobs", "job", "jobs", snapshot.savedJobs.map((row) => row.job));
  add("contracts", "job", "jobs", snapshot.contracts.map((row) => row.job));
  add("contracts", "proposal", "proposals", snapshot.contracts.map((row) => row.proposal));
  add("contracts", "client", "users", snapshot.contracts.map((row) => row.client));
  add("contracts", "freelancer", "users", snapshot.contracts.map((row) => row.freelancer));
  add("milestones", "contract", "contracts", snapshot.milestones.map((row) => row.contract));
  add("milestones", "payment.transaction", "transactions", snapshot.milestones.map((row) => row.payment?.transaction));
  add("reviews", "contract", "contracts", snapshot.reviews.map((row) => row.contract));
  add("reviews", "reviewer", "users", snapshot.reviews.map((row) => row.reviewer));
  add("reviews", "reviewee", "users", snapshot.reviews.map((row) => row.reviewee));
  add("conversations", "participants", "users", snapshot.conversations.flatMap((row) => row.participants));
  add("conversations", "context.job", "jobs", snapshot.conversations.map((row) => row.context.job));
  add("conversations", "context.proposal", "proposals", snapshot.conversations.map((row) => row.context.proposal));
  add("conversations", "context.contract", "contracts", snapshot.conversations.map((row) => row.context.contract));
  add("messages", "conversation", "conversations", snapshot.messages.map((row) => row.conversation));
  add("messages", "sender", "users", snapshot.messages.map((row) => row.sender));
  add("notifications", "user", "users", snapshot.notifications.map((row) => row.user));
  add("subscriptions", "user", "users", snapshot.subscriptions.map((row) => row.user));
  add("subscriptions", "lastTransaction", "transactions", snapshot.subscriptions.map((row) => row.lastTransaction));
  add("transactions", "user", "users", snapshot.transactions.map((row) => row.user));
  add("transactions", "counterparty", "users", snapshot.transactions.map((row) => row.counterparty));
  add("transactions", "refs.subscription", "subscriptions", snapshot.transactions.map((row) => row.refs?.subscription));
  add("transactions", "refs.contract", "contracts", snapshot.transactions.map((row) => row.refs?.contract));
  add("transactions", "refs.milestone", "milestones", snapshot.transactions.map((row) => row.refs?.milestone));
  return refs;
}

/** References resolve (to a demo record: anything else is a realm problem, reported separately). */
async function checkReferences(snapshot: Snapshot): Promise<{ references: IntegrityCheck; realm: IntegrityCheck }> {
  const dangling = new Findings();
  const realm = new Findings();
  const demoSets = new Map<Reference["target"], Set<string>>();
  for (const target of Object.keys(TARGET_MODELS) as Reference["target"][]) demoSets.set(target, await demoIds(TARGET_MODELS[target]));
  let checked = 0;
  for (const reference of referencesOf(snapshot)) {
    const demo = demoSets.get(reference.target) ?? new Set<string>();
    const outside = new Set<string>();
    for (const id of reference.ids) {
      const value = hex(id);
      if (!value) continue;
      checked += 1;
      if (!demo.has(value)) outside.add(value);
    }
    if (outside.size === 0) continue;
    const found = await existingIds(TARGET_MODELS[reference.target], [...outside]);
    for (const value of outside) {
      if (found.has(value)) realm.add(`demo ${reference.from}.${reference.field} points at real ${reference.target} record ${value}`);
      else dangling.add(`${reference.from}.${reference.field} points at missing ${reference.target} record ${value}`);
    }
  }

  // Taxonomy references (categories and skills are platform records, not demo).
  const categoryIds = new Set<string>();
  const skillIds = new Set<string>();
  for (const row of snapshot.jobs) {
    categoryIds.add(row.category.toHexString());
    for (const skill of row.skills) skillIds.add(skill.toHexString());
  }
  for (const row of snapshot.freelancerProfiles) {
    const category = hex(row.primaryCategory);
    if (category) categoryIds.add(category);
    for (const skill of row.skills) skillIds.add(skill.toHexString());
  }
  for (const row of snapshot.portfolio) for (const skill of row.skills) skillIds.add(skill.toHexString());
  const [categories, skills] = await Promise.all([existingIds(CategoryModel, [...categoryIds]), existingIds(SkillModel, [...skillIds])]);
  for (const id of categoryIds) if (!categories.has(id)) dangling.add(`category ${id} does not exist`);
  for (const id of skillIds) if (!skills.has(id)) dangling.add(`skill ${id} does not exist`);

  // Real records must not point at demo accounts or jobs.
  const demoUsers = [...(demoSets.get("users") ?? [])].map((id) => new mongoose.Types.ObjectId(id));
  const demoJobs = [...(demoSets.get("jobs") ?? [])].map((id) => new mongoose.Types.ObjectId(id));
  const real = { isDemo: { $ne: true } };
  const crossings: [string, Promise<number>][] = [
    ["proposals", ProposalModel.countDocuments({ ...real, $or: [{ job: { $in: demoJobs } }, { freelancer: { $in: demoUsers } }, { client: { $in: demoUsers } }] })],
    ["contracts", ContractModel.countDocuments({ ...real, $or: [{ job: { $in: demoJobs } }, { freelancer: { $in: demoUsers } }, { client: { $in: demoUsers } }] })],
    ["jobs", JobModel.countDocuments({ ...real, client: { $in: demoUsers } })],
    ["jobInvitations", JobInvitationModel.countDocuments({ ...real, $or: [{ job: { $in: demoJobs } }, { freelancer: { $in: demoUsers } }] })],
    ["reviews", ReviewModel.countDocuments({ ...real, $or: [{ reviewer: { $in: demoUsers } }, { reviewee: { $in: demoUsers } }] })],
    ["conversations", ConversationModel.countDocuments({ ...real, participants: { $in: demoUsers } })],
    ["messages", MessageModel.countDocuments({ ...real, sender: { $in: demoUsers } })],
    ["saved jobs", SavedJobModel.countDocuments({ ...real, $or: [{ job: { $in: demoJobs } }, { user: { $in: demoUsers } }] })],
  ];
  for (const [name, pending] of crossings) {
    const count = await pending;
    if (count > 0) realm.add(`${count} real ${name} point at demo accounts or jobs`);
  }
  return {
    references: dangling.result("References resolve", `${pluralize(checked, "reference")} and the taxonomy links of jobs, profiles and portfolio projects resolve.`),
    realm: realm.result("Demo and real data stay separate", "Demo records point only at demo records, and no real record points at a demo account or job."),
  };
}

const OPEN_MILESTONES = new Set(["PENDING", "IN_PROGRESS", "SUBMITTED", "CHANGES_REQUESTED"]);

function checkStatuses(snapshot: Snapshot): IntegrityCheck {
  const findings = new Findings();
  const proposals = new Map(snapshot.proposals.map((row) => [row._id.toHexString(), row]));
  const contracts = new Map(snapshot.contracts.map((row) => [row._id.toHexString(), row]));
  const contractByProposal = new Map(snapshot.contracts.filter((row) => row.status !== "DECLINED").map((row) => [row.proposal.toHexString(), row]));

  for (const contract of snapshot.contracts) {
    const id = contract._id.toHexString();
    const proposal = proposals.get(contract.proposal.toHexString());
    if (!proposal) continue;
    const accepted = proposal.statusHistory.some((change) => change.status === "ACCEPTED");
    if (!accepted) findings.add(`contract ${id} comes from proposal ${proposal._id.toHexString()}, which was never accepted`);
    if (contract.status === "DECLINED") {
      if (proposal.status === "ACCEPTED" && hex(proposal.contract) === id) findings.add(`declined contract ${id} still holds its proposal`);
    } else if (proposal.status !== "ACCEPTED" || hex(proposal.contract) !== id) {
      findings.add(`contract ${id} (${contract.status}) and its proposal (${proposal.status}) disagree`);
    }
    if (hex(proposal.job) !== hex(contract.job) || hex(proposal.freelancer) !== hex(contract.freelancer) || hex(proposal.client) !== hex(contract.client)) {
      findings.add(`contract ${id} does not match its proposal's job or people`);
    }
    if ((contract.status === "ACTIVE" || contract.status === "COMPLETED" || contract.status === "CANCELLED") && !contract.acceptedAt) findings.add(`contract ${id} is ${contract.status} without an acceptance time`);
    if (contract.status === "COMPLETED" && !contract.completedAt) findings.add(`completed contract ${id} has no completion time`);
    if (contract.status === "CANCELLED" && !contract.cancellation) findings.add(`cancelled contract ${id} has no cancellation`);
  }
  for (const proposal of snapshot.proposals) {
    if (proposal.status !== "ACCEPTED") continue;
    const contract = contractByProposal.get(proposal._id.toHexString());
    if (!contract || hex(proposal.contract) !== contract._id.toHexString()) findings.add(`accepted proposal ${proposal._id.toHexString()} has no contract`);
  }

  for (const milestone of snapshot.milestones) {
    const contract = contracts.get(milestone.contract.toHexString());
    if (!contract) continue;
    const id = milestone._id.toHexString();
    const status = milestone.status;
    const allowed =
      contract.status === "PENDING_ACCEPTANCE"
        ? status === "PENDING"
        : contract.status === "DECLINED"
          ? status === "CANCELLED"
          : contract.status === "ACTIVE" || contract.status === "DISPUTED"
            ? status !== "CANCELLED"
            : !OPEN_MILESTONES.has(status);
    if (!allowed) findings.add(`milestone ${id} is ${status} on a ${contract.status} contract`);
    const payment = milestone.payment.status;
    if ((payment === "RECORDED_OFF_PLATFORM" || payment === "CONFIRMED_OFF_PLATFORM") && (status !== "APPROVED" || !milestone.payment.transaction || !milestone.payment.recordedAt)) {
      findings.add(`milestone ${id} has a payment record but is ${status}`);
    }
    if (payment === "CONFIRMED_OFF_PLATFORM" && !milestone.payment.confirmedAt) findings.add(`milestone ${id} is confirmed without a confirmation time`);
  }

  const reviewKeys = new Set<string>();
  for (const review of snapshot.reviews) {
    const contract = contracts.get(review.contract.toHexString());
    if (!contract) continue;
    const id = review._id.toHexString();
    if (contract.status !== "COMPLETED") findings.add(`review ${id} is on a ${contract.status} contract`);
    const key = `${review.contract.toHexString()}:${review.direction}`;
    if (reviewKeys.has(key)) findings.add(`contract ${review.contract.toHexString()} has two ${review.direction} reviews`);
    reviewKeys.add(key);
    const [reviewer, reviewee] = review.direction === "CLIENT_TO_FREELANCER" ? [contract.client, contract.freelancer] : [contract.freelancer, contract.client];
    if (hex(review.reviewer) !== hex(reviewer) || hex(review.reviewee) !== hex(reviewee)) findings.add(`review ${id} is not between the contract's parties`);
  }

  for (const job of snapshot.jobs) {
    const id = job._id.toHexString();
    if (job.status !== "DRAFT" && !job.publishedAt) findings.add(`job ${id} is ${job.status} without a publish time`);
    if ((job.status === "FILLED" || job.status === "CLOSED") && !job.closedAt) findings.add(`job ${id} is ${job.status} without a closing time`);
    if (job.status === "FILLED" && job.hiredCount < job.freelancersNeeded) findings.add(`filled job ${id} hired ${job.hiredCount} of ${job.freelancersNeeded}`);
    if ((job.status === "OPEN" || job.status === "PAUSED") && job.hiredCount >= job.freelancersNeeded) findings.add(`job ${id} is ${job.status} with every seat filled`);
  }

  const proposalByInvitation = new Set(snapshot.proposals.map((row) => hex(row.invitation)).filter((value): value is string => value !== null));
  for (const invitation of snapshot.invitations) {
    if (invitation.status === "ACCEPTED" && !proposalByInvitation.has(invitation._id.toHexString())) findings.add(`accepted invitation ${invitation._id.toHexString()} has no proposal`);
  }
  return findings.result(
    "Statuses are coherent",
    "Contracts come from accepted proposals, milestones match their contract, reviews are on completed contracts, and job and invitation states agree.",
  );
}

function ratingTotals(snapshot: Snapshot): Map<string, { sum: number; count: number }> {
  const totals = new Map<string, { sum: number; count: number }>();
  for (const review of snapshot.reviews) {
    const key = review.reviewee.toHexString();
    const entry = totals.get(key) ?? { sum: 0, count: 0 };
    entry.sum += review.rating;
    entry.count += 1;
    totals.set(key, entry);
  }
  return totals;
}

function countBy<T>(rows: readonly T[], key: (row: T) => string | null): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const value = key(row);
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

async function checkCounters(snapshot: Snapshot): Promise<IntegrityCheck> {
  const findings = new Findings();
  const proposalCounts = countBy(snapshot.proposals, (row) => (row.status === "WITHDRAWN" ? null : row.job.toHexString()));
  const hiredCounts = countBy(snapshot.contracts, (row) => (row.acceptedAt ? row.job.toHexString() : null));
  for (const job of snapshot.jobs) {
    const id = job._id.toHexString();
    if (job.proposalCount !== (proposalCounts.get(id) ?? 0)) findings.add(`job ${id} proposalCount ${job.proposalCount}, expected ${proposalCounts.get(id) ?? 0}`);
    if (job.hiredCount !== (hiredCounts.get(id) ?? 0)) findings.add(`job ${id} hiredCount ${job.hiredCount}, expected ${hiredCounts.get(id) ?? 0}`);
  }
  const ratings = ratingTotals(snapshot);
  const rated = (user: Id, avg: number, count: number, label: string) => {
    const totals = ratings.get(user.toHexString()) ?? { sum: 0, count: 0 };
    const expected = totals.count > 0 ? totals.sum / totals.count : 0;
    if (count !== totals.count || Math.abs(avg - expected) > RATING_TOLERANCE) {
      findings.add(`${label} ${user.toHexString()} rating ${avg.toFixed(2)} from ${count}, expected ${expected.toFixed(2)} from ${totals.count}`);
    }
  };
  const completed = countBy(snapshot.contracts, (row) => (row.status === "COMPLETED" ? row.freelancer.toHexString() : null));
  for (const profile of snapshot.freelancerProfiles) {
    rated(profile.user, profile.ratingAvg, profile.ratingCount, "freelancer");
    const expected = completed.get(profile.user.toHexString()) ?? 0;
    if (profile.jobsCompleted !== expected) findings.add(`freelancer ${profile.user.toHexString()} jobsCompleted ${profile.jobsCompleted}, expected ${expected}`);
  }
  const posted = countBy(snapshot.jobs, (row) => (row.publishedAt && !row.deletedAt ? row.client.toHexString() : null));
  const hires = countBy(snapshot.contracts, (row) => (row.acceptedAt ? row.client.toHexString() : null));
  for (const profile of snapshot.clientProfiles) {
    const user = profile.user.toHexString();
    rated(profile.user, profile.ratingAvg, profile.ratingCount, "client");
    if (profile.jobsPosted < (posted.get(user) ?? 0)) findings.add(`client ${user} jobsPosted ${profile.jobsPosted}, expected at least ${posted.get(user) ?? 0}`);
    if (profile.hires !== (hires.get(user) ?? 0)) findings.add(`client ${user} hires ${profile.hires}, expected ${hires.get(user) ?? 0}`);
  }

  const byConversation = new Map<string, typeof snapshot.messages>();
  for (const message of snapshot.messages) {
    const key = message.conversation.toHexString();
    const list = byConversation.get(key) ?? [];
    list.push(message);
    byConversation.set(key, list);
  }
  for (const conversation of snapshot.conversations) {
    const id = conversation._id.toHexString();
    const messages = (byConversation.get(id) ?? []).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a._id.toHexString().localeCompare(b._id.toHexString()));
    const last = messages[messages.length - 1];
    if (last) {
      if (time(conversation.lastMessageAt) !== last.createdAt.getTime()) findings.add(`conversation ${id} lastMessageAt does not match its latest message`);
      const preview = messagePreview(last.body, last.attachments);
      if (!conversation.lastMessage || conversation.lastMessage.body !== preview || hex(conversation.lastMessage.sender) !== hex(last.sender)) {
        findings.add(`conversation ${id} preview does not match its latest message`);
      }
    }
    for (const entry of conversation.unread) {
      const reader = entry.user.toHexString();
      const readAt = conversation.reads.find((read) => read.user.toHexString() === reader)?.lastReadAt?.getTime() ?? 0;
      const expected = messages.filter((message) => message.kind === "USER" && message.sender && message.sender.toHexString() !== reader && message.createdAt.getTime() > readAt).length;
      if (entry.count !== expected) findings.add(`conversation ${id} unread ${entry.count} for ${reader}, expected ${expected}`);
    }
  }
  return findings.result("Counters match the records", "Proposal and hire counts, ratings, completed jobs, hires, previews and unread counts agree with the records.");
}

function checkTimestamps(snapshot: Snapshot): IntegrityCheck {
  const findings = new Findings();
  const now = Date.now();
  const anchors = new Map(snapshot.batches.map((batch) => [batch.batchId, (batch.anchorAt ?? batch.startedAt).getTime()]));
  const users = new Map(snapshot.users.map((row) => [row._id.toHexString(), row.createdAt.getTime()]));
  const jobs = new Map(snapshot.jobs.map((row) => [row._id.toHexString(), row]));
  const proposals = new Map(snapshot.proposals.map((row) => [row._id.toHexString(), row]));
  const contracts = new Map(snapshot.contracts.map((row) => [row._id.toHexString(), row]));
  const conversations = new Map(snapshot.conversations.map((row) => [row._id.toHexString(), row.createdAt.getTime()]));
  const before = (earlier: number | null | undefined, later: number | null | undefined, problem: () => string) => {
    if (earlier === null || earlier === undefined || later === null || later === undefined) return;
    if (earlier > later) findings.add(problem());
  };

  const windowed: [string, { createdAt: Date; demoBatchId?: string | null; _id: Id }[]][] = [
    ["users", snapshot.users],
    ["jobs", snapshot.jobs],
    ["proposals", snapshot.proposals],
    ["contracts", snapshot.contracts],
    ["milestones", snapshot.milestones],
    ["reviews", snapshot.reviews],
    ["conversations", snapshot.conversations],
    ["messages", snapshot.messages],
    ["notifications", snapshot.notifications],
    ["transactions", snapshot.transactions],
    ["subscriptions", snapshot.subscriptions],
    ["saved jobs", snapshot.savedJobs],
    ["portfolio projects", snapshot.portfolio],
  ];
  for (const [name, rows] of windowed) {
    for (const row of rows) {
      const created = row.createdAt.getTime();
      if (created > now + SKEW_MS) findings.add(`${name} record ${row._id.toHexString()} is in the future`);
      const anchor = row.demoBatchId ? anchors.get(row.demoBatchId) : undefined;
      if (anchor !== undefined && (created > anchor + SKEW_MS || created < anchor - YEAR_MS)) findings.add(`${name} record ${row._id.toHexString()} is outside its batch's 12 months`);
    }
  }

  for (const job of snapshot.jobs) {
    const id = job._id.toHexString();
    before(users.get(job.client.toHexString()), job.createdAt.getTime(), () => `job ${id} predates its client's account`);
    before(job.createdAt.getTime(), time(job.publishedAt), () => `job ${id} was published before it was created`);
    before(time(job.publishedAt), time(job.closedAt), () => `job ${id} closed before it was published`);
  }
  for (const proposal of snapshot.proposals) {
    const id = proposal._id.toHexString();
    const job = jobs.get(proposal.job.toHexString());
    before(users.get(proposal.freelancer.toHexString()), proposal.createdAt.getTime(), () => `proposal ${id} predates its freelancer's account`);
    before(time(job?.publishedAt), proposal.createdAt.getTime(), () => `proposal ${id} predates its job`);
    let previous = 0;
    for (const change of proposal.statusHistory) {
      before(previous, change.at.getTime(), () => `proposal ${id} history is out of order`);
      previous = change.at.getTime();
    }
  }
  for (const contract of snapshot.contracts) {
    const id = contract._id.toHexString();
    const proposal = proposals.get(contract.proposal.toHexString());
    before(proposal?.createdAt.getTime(), contract.createdAt.getTime(), () => `contract ${id} predates its proposal`);
    before(contract.createdAt.getTime(), time(contract.acceptedAt), () => `contract ${id} was accepted before it was offered`);
    before(time(contract.acceptedAt), time(contract.completedAt), () => `contract ${id} was completed before it was accepted`);
    before(time(contract.acceptedAt), time(contract.cancellation?.at), () => `contract ${id} was cancelled before it was accepted`);
    let previous = 0;
    for (const change of contract.statusHistory) {
      before(previous, change.at.getTime(), () => `contract ${id} history is out of order`);
      previous = change.at.getTime();
    }
  }
  for (const milestone of snapshot.milestones) {
    const id = milestone._id.toHexString();
    const contract = contracts.get(milestone.contract.toHexString());
    before(contract?.createdAt.getTime(), milestone.createdAt.getTime(), () => `milestone ${id} predates its contract`);
    before(time(contract?.acceptedAt), time(milestone.submission?.at), () => `milestone ${id} was submitted before the contract was accepted`);
    for (const revision of milestone.revisions) before(time(contract?.acceptedAt), revision.at.getTime(), () => `milestone ${id} has a change request before the contract was accepted`);
    before(time(milestone.submission?.at), time(milestone.approval?.at), () => `milestone ${id} was approved before it was submitted`);
    before(time(milestone.approval?.at), time(milestone.payment.recordedAt), () => `milestone ${id} payment was recorded before approval`);
    before(time(milestone.payment.recordedAt), time(milestone.payment.confirmedAt), () => `milestone ${id} payment was confirmed before it was recorded`);
  }
  for (const review of snapshot.reviews) {
    const contract = contracts.get(review.contract.toHexString());
    before(time(contract?.completedAt), review.createdAt.getTime(), () => `review ${review._id.toHexString()} predates the contract's completion`);
  }
  for (const message of snapshot.messages) {
    before(conversations.get(message.conversation.toHexString()), message.createdAt.getTime(), () => `message ${message._id.toHexString()} predates its conversation`);
  }
  for (const notification of snapshot.notifications) {
    before(users.get(notification.user.toHexString()), notification.createdAt.getTime(), () => `notification ${notification._id.toHexString()} predates its recipient's account`);
  }
  for (const saved of snapshot.savedJobs) {
    before(time(jobs.get(saved.job.toHexString())?.publishedAt), saved.createdAt.getTime(), () => `saved job ${saved._id.toHexString()} predates the job`);
  }
  return findings.result("Timestamps are in order", "Accounts come before jobs, jobs before proposals, proposals before contracts, then milestones and reviews; nothing is in the future or older than its batch's 12 months.");
}

function demoEmailSummary(accounts: number, suffix: string): string {
  if (accounts === 0) return `There are no demo accounts, and no real account uses ${suffix}.`;
  if (accounts === 1) return `The demo account uses ${suffix}, and no real account does.`;
  return `All ${pluralize(accounts, "demo account")} use ${suffix}, and no real account does.`;
}

async function checkAccounts(snapshot: Snapshot): Promise<{ emails: IntegrityCheck; logins: IntegrityCheck }> {
  const emails = new Findings();
  const suffix = `@${DEMO_EMAIL_DOMAIN}`;
  for (const user of snapshot.users) if (!user.email.endsWith(suffix)) emails.add(`demo account ${user._id.toHexString()} uses ${user.email}`);
  const realOnDemoDomain = await UserModel.countDocuments({ isDemo: { $ne: true }, email: { $regex: `${suffix.replace(/\./g, "\\.")}$` } });
  if (realOnDemoDomain > 0) emails.add(`${realOnDemoDomain} real accounts use the demo email domain`);

  const logins = new Findings();
  const db = mongoose.connection.db;
  const demoById = new Map(snapshot.users.map((user) => [user._id.toHexString(), user]));
  if (db && demoById.size > 0) {
    const userIds = [...snapshot.users.map((user) => user._id), ...snapshot.users.map((user) => user._id.toHexString())];
    const accounts = await db.collection("accounts").find({ userId: { $in: userIds } }, { projection: { userId: 1, providerId: 1 } }).toArray();
    for (const account of accounts) {
      const user = demoById.get(String(account.userId));
      if (user && !user.isShowcase) logins.add(`demo account ${user._id.toHexString()} has a ${String(account.providerId)} login`);
    }
  }
  for (const user of snapshot.users) {
    if (!user.isShowcase && user.authProviders.length > 0) logins.add(`demo account ${user._id.toHexString()} lists sign-in methods`);
  }
  return {
    emails: emails.result("Demo emails use the reserved domain", demoEmailSummary(snapshot.users.length, suffix)),
    logins: logins.result("Only showcase accounts can sign in", "No demo account other than the labelled showcase accounts has a password or other login."),
  };
}

async function checkMemberships(snapshot: Snapshot): Promise<IntegrityCheck> {
  const findings = new Findings();
  const demoUsers = new Set(snapshot.users.map((user) => user._id.toHexString()));
  for (const subscription of snapshot.subscriptions) {
    const id = subscription._id.toHexString();
    if (!demoUsers.has(subscription.user.toHexString())) findings.add(`demo membership ${id} belongs to a real account`);
    if (subscription.source !== "PAYMENT" || subscription.environment !== "NONE") findings.add(`demo membership ${id} is ${subscription.source}/${subscription.environment}`);
  }
  for (const transaction of snapshot.transactions) {
    const id = transaction._id.toHexString();
    if (!demoUsers.has(transaction.user.toHexString()) || (transaction.counterparty && !demoUsers.has(transaction.counterparty.toHexString()))) {
      findings.add(`demo payment record ${id} involves a real account`);
    }
    if (transaction.environment !== "NONE" || transaction.provider === "RAZORPAY") findings.add(`demo payment record ${id} is ${transaction.provider}/${transaction.environment}`);
    if (transaction.kind === "SUBSCRIPTION_PAYMENT" && (transaction.provider !== "MANUAL" || transaction.notes !== DEMO_RECORD_NOTE)) findings.add(`demo membership payment ${id} is not labelled as a demo record`);
  }
  const demoUserIds = snapshot.users.map((user) => user._id);
  const [realSubscriptions, realTransactions, demoInvoices] = await Promise.all([
    SubscriptionModel.countDocuments({ isDemo: { $ne: true }, user: { $in: demoUserIds } }),
    TransactionModel.countDocuments({ isDemo: { $ne: true }, $or: [{ user: { $in: demoUserIds } }, { counterparty: { $in: demoUserIds } }] }),
    InvoiceModel.countDocuments({ isDemo: true }),
  ]);
  if (realSubscriptions > 0) findings.add(`${realSubscriptions} real memberships belong to demo accounts`);
  if (realTransactions > 0) findings.add(`${realTransactions} real payment records involve demo accounts`);
  if (demoInvoices > 0) findings.add(`${demoInvoices} demo invoices exist`);
  return findings.result(
    "Memberships and payment records stay in their realm",
    `${pluralize(snapshot.subscriptions.length, "demo membership")} and ${pluralize(snapshot.transactions.length, "demo payment record")} involve only demo accounts, are labelled and never invoiced.`,
  );
}

export async function runVerify(): Promise<IntegrityReport> {
  const started = Date.now();
  await connectDB();
  const counts = await countDemoDocuments();
  const snapshot = await loadSnapshot();
  const { references, realm } = await checkReferences(snapshot);
  const { emails, logins } = await checkAccounts(snapshot);
  const checks: IntegrityCheck[] = [
    checkBatches(snapshot),
    references,
    realm,
    checkStatuses(snapshot),
    await checkCounters(snapshot),
    checkTimestamps(snapshot),
    emails,
    logins,
    await checkMemberships(snapshot),
  ];
  return {
    ok: checks.every((check) => check.passed),
    checkedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    counts: Object.fromEntries(DEMO_COLLECTIONS.map((entry) => [entry.name, counts[entry.name] ?? 0])),
    checks,
  };
}
