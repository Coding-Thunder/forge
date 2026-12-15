import "server-only";
import type { Types } from "mongoose";
import type { JobStatus, ProposalStatus } from "@/lib/domain/enums";
import type { PlatformPricing } from "@/lib/domain/platform-settings";
import { ValidationError } from "@/server/errors";
import type { JobTemplate } from "../content";
import { IdFactory } from "../ids";
import { Random } from "../random";
import type { Taxonomy, TaxonomyCategory } from "../taxonomy";
import { addDays, addMs, between, DAY_MS, daysBefore, HOUR_MS, maxDate, minDate, MINUTE_MS } from "../time";
import type { SeedQuantities } from "../types";
import { newWritingUsage, type WritingUsage } from "../variety";
import type { World, WorldClient, WorldContract, WorldFreelancer, WorldJob, WorldNotification } from "../world";
import { buildConversations, notificationCandidates, selectNotifications } from "./activity";
import {
  addForcedProposal,
  addInvitation,
  addProposals,
  addReview,
  addSavedJob,
  allocateProposals,
  buildContract,
  buildJob,
  contractStatusCounts,
  jobDescription,
  linkInvitationToProposal,
  planJobs,
  type ContractPlanStatus,
  type JobPlan,
  type MarketContext,
} from "./market";
import { buildMemberships } from "./memberships";
import { buildClient, buildClients, buildFreelancers, type PeopleContext, type TakenIdentifiers } from "./people";

/**
 * The generator's two entry points: an initial seed (`buildSeedWorld`) and
 * an additional batch (`buildGenerateWorld`). Both are pure: given the same
 * seed, quantities, anchor, taxonomy and taken identifiers they build the
 * same content. Only document ids depend on the batch id.
 */

export const SHOWCASE_EMAILS = {
  FREELANCER: "showcase.freelancer@demo.forge.invalid",
  CLIENT: "showcase.client@demo.forge.invalid",
} as const;

export const SHOWCASE_PEOPLE = {
  FREELANCER: { fullName: "Meera Iyer", firstName: "Meera", lastName: "Iyer", region: "india", city: "Bengaluru", country: "India" },
  CLIENT: { fullName: "Kabir Malhotra", firstName: "Kabir", lastName: "Malhotra", region: "india", city: "Mumbai", country: "India" },
} as const;

/** Ids of the showcase accounts, created through Better Auth before the world is built. */
export interface ShowcaseIds {
  freelancer: Types.ObjectId;
  client: Types.ObjectId;
}

/**
 * Records an initial seed may add around the marketplace itself. The
 * development seed has both; the production marketplace seed turns both off
 * (owner decision 2026-12-15: never fabricate payment records or earnings).
 */
export interface SeedWorldProfile {
  /** Memberships for about 30% of the accounts, each with simulated SUBSCRIPTION_PAYMENT records. */
  memberships: boolean;
  /** Off-platform payment records (recorded or confirmed) on approved milestones; without them every milestone stays UNPAID. */
  offPlatformPaymentRecords: boolean;
}

/** What `buildSeedWorld` builds when no profile is given (the development seed). */
export const DEVELOPMENT_WORLD_PROFILE: Readonly<SeedWorldProfile> = Object.freeze({ memberships: true, offPlatformPaymentRecords: true });

export interface SeedWorldInput {
  seed: number;
  batchId: string;
  anchor: Date;
  quantities: SeedQuantities;
  taxonomy: Taxonomy;
  pricing: PlatformPricing;
  taken: TakenIdentifiers;
  takenSlugs: Set<string>;
  showcase: ShowcaseIds | null;
  /** Defaults to DEVELOPMENT_WORLD_PROFILE. */
  profile?: SeedWorldProfile;
}

export interface GenerateQuantities {
  jobs: number;
  freelancers: number;
  clients: number;
}

export interface GenerateWorldInput {
  seed: number;
  batchId: string;
  anchor: Date;
  quantities: GenerateQuantities;
  taxonomy: Taxonomy;
  pricing: PlatformPricing;
  taken: TakenIdentifiers;
  takenSlugs: Set<string>;
  existingClients: WorldClient[];
  existingFreelancers: WorldFreelancer[];
}

const SHOWCASE_INDEX = 1_000_000;
const PROPOSAL_CONVERSATION_SHARE = 0.12;

// Validation -------------------------------------------------------------------------------

const QUANTITY_MAX: Readonly<SeedQuantities> = {
  freelancers: 20_000,
  clients: 5_000,
  jobs: 20_000,
  proposals: 100_000,
  contracts: 20_000,
  reviews: 40_000,
  messages: 200_000,
  portfolioProjects: 60_000,
  notifications: 200_000,
};

const QUANTITY_LABELS: Readonly<Record<keyof SeedQuantities, string>> = {
  freelancers: "Freelancers",
  clients: "Clients",
  jobs: "Jobs",
  proposals: "Proposals",
  contracts: "Contracts",
  reviews: "Reviews",
  messages: "Messages",
  portfolioProjects: "Portfolio projects",
  notifications: "Notifications",
};

/** Throws ValidationError (with field errors) when the quantities cannot make a coherent data set. */
export function validateSeedQuantities(q: SeedQuantities): void {
  const errors: Record<string, string[]> = {};
  const fail = (field: keyof SeedQuantities, message: string) => {
    errors[field] = [...(errors[field] ?? []), message];
  };
  for (const field of Object.keys(QUANTITY_MAX) as (keyof SeedQuantities)[]) {
    const value = q[field];
    if (!Number.isInteger(value) || value < 0) fail(field, `${QUANTITY_LABELS[field]} must be a whole number of 0 or more.`);
    else if (value > QUANTITY_MAX[field]) fail(field, `${QUANTITY_LABELS[field]} can be at most ${QUANTITY_MAX[field].toLocaleString("en-IN")}.`);
  }
  if (Object.keys(errors).length === 0) {
    if (q.jobs > 0 && q.clients < 1) fail("clients", "Jobs need at least one client.");
    if (q.proposals > 0 && (q.jobs < 1 || q.freelancers < 1)) fail("proposals", "Proposals need at least one job and one freelancer.");
    if (q.proposals > q.jobs * q.freelancers) fail("proposals", "Each freelancer can send only one proposal per job; add jobs or freelancers.");
    if (q.contracts > Math.min(q.jobs, q.proposals)) fail("contracts", "Each contract needs its own job and accepted proposal; use at most as many contracts as jobs and proposals.");
    if (q.reviews > q.contracts * 2) fail("reviews", "Each contract can have at most two reviews.");
    if (q.portfolioProjects > q.freelancers * 3) fail("portfolioProjects", "Use at most three portfolio projects per freelancer.");
    if (q.messages > 0 && q.proposals < 1) fail("messages", "Messages need at least one proposal to talk about.");
    if (q.notifications > q.proposals + q.contracts) fail("notifications", "Use at most as many notifications as proposals and contracts together.");
  }
  if (Object.keys(errors).length > 0) throw new ValidationError("Check the demo data quantities.", errors);
}

export function validateGenerateQuantities(q: GenerateQuantities, existingClients: number): void {
  const errors: Record<string, string[]> = {};
  for (const field of ["jobs", "freelancers", "clients"] as const) {
    const value = q[field];
    if (!Number.isInteger(value) || value < 0) errors[field] = [`${QUANTITY_LABELS[field]} must be a whole number of 0 or more.`];
    else if (value > QUANTITY_MAX[field]) errors[field] = [`${QUANTITY_LABELS[field]} can be at most ${QUANTITY_MAX[field].toLocaleString("en-IN")}.`];
  }
  if (Object.keys(errors).length === 0) {
    if (q.jobs + q.freelancers + q.clients === 0) errors.jobs = ["Add at least one job, freelancer or client."];
    else if (q.jobs > 0 && q.clients + existingClients === 0) errors.clients = ["Jobs need at least one demo client."];
  }
  if (Object.keys(errors).length > 0) throw new ValidationError("Check the quantities to generate.", errors);
}

// Shared steps -----------------------------------------------------------------------------

function emptyWorld(batchId: string, anchor: Date): World {
  return {
    batchId,
    anchor,
    clients: [],
    freelancers: [],
    existingClients: [],
    existingFreelancers: [],
    jobs: [],
    proposals: [],
    invitations: [],
    contracts: [],
    milestones: [],
    reviews: [],
    transactions: [],
    subscriptions: [],
    savedJobs: [],
    conversations: [],
    messages: [],
    notifications: [],
  };
}

function groupByCategory(freelancers: readonly WorldFreelancer[]): Map<string, WorldFreelancer[]> {
  const groups = new Map<string, WorldFreelancer[]>();
  for (const freelancer of freelancers) {
    const list = groups.get(freelancer.category.slug) ?? [];
    list.push(freelancer);
    groups.set(freelancer.category.slug, list);
  }
  return groups;
}

/** Final job fields that depend on its contracts: hires, closing and pause times, the description. */
function finalizeJob(rng: Random, job: WorldJob, anchor: Date, usage: WritingUsage): void {
  const latest = daysBefore(anchor, 10 / (24 * 60));
  const accepted = job.contracts.filter((contract): contract is WorldContract & { acceptedAt: Date } => contract.acceptedAt !== null);
  const hires = accepted.length;
  const events = job.contracts.flatMap((contract) => [contract.createdAt, contract.acceptedAt, contract.declinedAt]).filter((at): at is Date => at instanceof Date);
  const lastEvent = maxDate(job.publishedAt, ...events);
  if (job.status === "FILLED" && hires === 0) job.status = "CLOSED";
  const extraSeats = () => (rng.chance(0.06) ? rng.int(2, 3) : 1);

  if (job.status === "FILLED") {
    job.freelancersNeeded = hires;
    job.closedAt = maxDate(...accepted.map((contract) => contract.acceptedAt));
  } else {
    job.freelancersNeeded = hires > 0 ? hires + rng.int(1, 2) : extraSeats();
  }
  if (job.status === "CLOSED") {
    const typical = addDays(job.publishedAt, rng.float(7, 60));
    const closing = typical.getTime() < latest.getTime() ? typical : between(() => rng.next(), addMs(job.publishedAt, (latest.getTime() - job.publishedAt.getTime()) * 0.5), latest);
    job.closedAt = minDate(maxDate(closing, addMs(lastEvent, rng.float(2, 240) * HOUR_MS)), latest);
  }
  if (job.status === "PAUSED") {
    const from = maxDate(addDays(job.publishedAt, 1), addMs(lastEvent, HOUR_MS));
    const to = daysBefore(anchor, 0.2);
    job.pausedAt = to.getTime() > from.getTime() ? between(() => rng.next(), from, to) : maxDate(addMs(lastEvent, MINUTE_MS), minDate(to, latest));
  }
  job.description = jobDescription(rng, job, usage);
  job.updatedAt = maxDate(job.publishedAt, job.closedAt ?? job.publishedAt, job.pausedAt ?? job.publishedAt, ...accepted.map((contract) => contract.acceptedAt));
}

function addContracts(market: MarketContext, world: World, jobs: readonly WorldJob[], plans: readonly JobPlan[], byCategory: Map<string, WorldFreelancer[]>, everyone: readonly WorldFreelancer[]): WorldContract[] {
  const bothReviews: WorldContract[] = [];
  jobs.forEach((job, index) => {
    const plan = plans[index];
    if (!plan) return;
    plan.contracts.forEach((contractPlan, position) => {
      const built = buildContract(market, job, contractPlan, position, byCategory, everyone);
      if (!built) return;
      job.contracts.push(built.contract);
      world.contracts.push(built.contract);
      world.transactions.push(...built.transactions);
      if (contractPlan.bothReviews) bothReviews.push(built.contract);
    });
  });
  return bothReviews;
}

/** Proposals until the job list holds `target` in total (pinned targets first, then by popularity). */
function fillProposals(market: MarketContext, jobs: readonly WorldJob[], target: number, fixedTargets: Map<WorldJob, number>, byCategory: Map<string, WorldFreelancer[]>, everyone: readonly WorldFreelancer[]): void {
  const current = () => jobs.reduce((sum, job) => sum + job.proposals.length, 0);
  const fixed = new Map<WorldJob, number>();
  for (const [job, wanted] of fixedTargets) fixed.set(job, Math.max(0, wanted - job.proposals.length));
  const targets = allocateProposals(market.rng.fork("allocation"), jobs, Math.max(0, target - current()), fixed, everyone.length, market.anchor);
  for (const job of jobs) addProposals(market, job, targets.get(job) ?? 0, byCategory, everyone);
  for (let round = 0; round < 4 && current() < target; round += 1) {
    const extra: MarketContext = { ...market, rng: market.rng.fork(`extra-proposals:${round}`) };
    for (const job of extra.rng.shuffle(jobs)) {
      if (current() >= target) break;
      addProposals(extra, job, 1, byCategory, everyone);
    }
  }
}

/** Invitations: some proposals answer one (accepted invitation), and open jobs have pending, declined or expired ones. */
function addInvitations(rng: Random, world: World, jobs: readonly WorldJob[], everyone: readonly WorldFreelancer[], standalone: number, linkedShare: number): void {
  const anchor = world.anchor;
  for (const job of jobs) {
    for (const proposal of job.proposals) {
      if (proposal.freelancer.visibility !== "PUBLIC" || !rng.chance(linkedShare)) continue;
      const from = maxDate(addMs(job.publishedAt, 10 * MINUTE_MS), addMs(proposal.freelancer.createdAt, HOUR_MS));
      const to = addMs(proposal.createdAt, -HOUR_MS);
      if (to.getTime() <= from.getTime()) continue;
      const invitation = addInvitation(rng, job, proposal.freelancer, between(() => rng.next(), from, to, 0.7), anchor, "FOR_PROPOSAL");
      linkInvitationToProposal(invitation, proposal);
    }
  }
  const open = jobs.filter((job) => job.status === "OPEN");
  const latest = daysBefore(anchor, 30 / (24 * 60));
  for (let made = 0, attempts = 0; made < standalone && attempts < standalone * 5 && open.length > 0; attempts += 1) {
    const job = rng.pick(open);
    const busy = new Set<WorldFreelancer>([...job.proposals.map((proposal) => proposal.freelancer), ...job.invitations.map((invitation) => invitation.freelancer)]);
    const candidates = everyone.filter((freelancer) => freelancer.visibility === "PUBLIC" && !busy.has(freelancer));
    if (candidates.length === 0) continue;
    const freelancer = rng.pick(candidates);
    const from = maxDate(addMs(job.publishedAt, HOUR_MS), addMs(freelancer.createdAt, HOUR_MS));
    if (latest.getTime() <= from.getTime()) continue;
    addInvitation(rng, job, freelancer, between(() => rng.next(), from, latest), anchor, "OPEN");
    made += 1;
  }
}

function addSavedJobs(rng: Random, world: World, jobs: readonly WorldJob[], savers: readonly WorldFreelancer[], target: number): void {
  if (jobs.length === 0 || savers.length === 0) return;
  const open = jobs.filter((job) => job.status === "OPEN");
  const seen = new Set<string>();
  for (let attempts = 0; world.savedJobs.length < target && attempts < target * 4; attempts += 1) {
    const freelancer = rng.pick(savers);
    const job = open.length > 0 && rng.chance(0.7) ? rng.pick(open) : rng.pick(jobs);
    const key = `${freelancer.key}|${job.index}`;
    if (seen.has(key)) continue;
    const saved = addSavedJob(rng, freelancer, job, world.anchor);
    if (!saved) continue;
    seen.add(key);
    world.savedJobs.push(saved);
  }
}

/** Ids in creation order; ids of showcase accounts were given by Better Auth. */
function assignIds(ids: IdFactory, world: World): void {
  const byTime = <T extends { createdAt: Date }>(items: readonly T[]) => [...items].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const user of byTime([...world.clients, ...world.freelancers])) {
    if (!user.id) user.id = ids.next(user.createdAt);
    user.profileId = ids.next(addMs(user.createdAt, 3 * MINUTE_MS));
  }
  for (const freelancer of world.freelancers) for (const project of freelancer.portfolio) project.id = ids.next(project.createdAt);
  for (const record of byTime(world.subscriptions)) record.id = ids.next(record.createdAt);
  for (const record of byTime(world.transactions)) record.id = ids.next(record.createdAt);
  for (const record of world.jobs) record.id = ids.next(record.createdAt);
  for (const record of byTime(world.invitations)) record.id = ids.next(record.createdAt);
  for (const record of byTime(world.proposals)) record.id = ids.next(record.createdAt);
  for (const record of byTime(world.savedJobs)) record.id = ids.next(record.createdAt);
  for (const record of byTime(world.contracts)) record.id = ids.next(record.createdAt);
  for (const record of world.milestones) record.id = ids.next(record.createdAt);
  for (const record of byTime(world.reviews)) record.id = ids.next(record.createdAt);
}

function collectRecords(world: World, jobs: WorldJob[]): void {
  world.jobs = jobs;
  world.proposals = jobs.flatMap((job) => job.proposals);
  world.invitations = jobs.flatMap((job) => job.invitations);
  world.milestones = world.contracts.flatMap((contract) => contract.milestones);
  world.reviews = world.contracts.flatMap((contract) => contract.reviews);
}

function finishActivity(rng: Random, ids: IdFactory, world: World, messages: number, proposalShare: number, notifications: number | null): void {
  const { notifications: messageNotifications } = buildConversations(rng.fork("conversations"), ids, world, { messages, proposalShare });
  const candidates: WorldNotification[] = [...notificationCandidates(world), ...messageNotifications];
  world.notifications = selectNotifications(rng.fork("notifications"), candidates, notifications, world.anchor);
  for (const entry of world.notifications) entry.id = ids.next(entry.createdAt);
  const views = rng.fork("views");
  for (const job of world.jobs) {
    const ageDays = Math.max(0.1, (world.anchor.getTime() - job.publishedAt.getTime()) / DAY_MS);
    job.viewCount = job.proposals.length * views.int(4, 12) + Math.round(Math.min(ageDays, 60) * views.float(0.5, 4));
  }
}

// Initial seed -----------------------------------------------------------------------------

function showcaseCategory(taxonomy: Taxonomy): TaxonomyCategory {
  const preferred = taxonomy.categoryBySlug.get("web-development");
  const first = taxonomy.categories[0];
  if (preferred) return preferred;
  if (!first) throw new ValidationError("The taxonomy has no categories.");
  return first;
}

/**
 * Hand-picked scenarios for the showcase accounts: every state a visitor
 * should be able to see. The freelancer has proposals in every status, an
 * offer to answer, active contracts with milestones at different stages,
 * completed and reviewed work with confirmed (simulated, off-platform)
 * payments; the client has open jobs with proposals to review and a
 * shortlist, active contracts with submitted milestones to approve and
 * completed, reviewed contracts. Both get conversations with unread messages
 * (activity.ts).
 */
function showcasePlans(freelancer: WorldFreelancer, client: WorldClient): JobPlan[] {
  const category = freelancer.category.slug;
  const proposal = (status: Exclude<ProposalStatus, "ACCEPTED">) => [{ freelancer, status }];
  const plan = (fields: Partial<JobPlan> & { status: JobStatus; ageDays: number }): JobPlan => ({ contracts: [], forcedProposals: [], ...fields });
  return [
    // The two showcase accounts work together: one milestone approved and paid, the next waits for the client's review.
    plan({ client, categorySlug: category, status: "FILLED", ageDays: 30, contracts: [{ status: "ACTIVE", freelancer, openMilestone: "SUBMITTED", approvedMilestones: 1, paid: true }] }),
    // The client's other work.
    plan({ client, status: "FILLED", ageDays: 45, contracts: [{ status: "ACTIVE", openMilestone: "SUBMITTED" }] }),
    plan({ client, status: "FILLED", ageDays: 150, contracts: [{ status: "COMPLETED", bothReviews: true, paid: true }] }),
    plan({ client, status: "OPEN", ageDays: 6, proposalTarget: 10, shortlisted: 2 }),
    plan({ client, status: "OPEN", ageDays: 15, proposalTarget: 9, shortlisted: 1 }),
    plan({ client, status: "CLOSED", ageDays: 120 }),
    // The freelancer's other work.
    plan({ categorySlug: category, status: "FILLED", ageDays: 200, contracts: [{ status: "COMPLETED", freelancer, bothReviews: true, paid: true }] }),
    plan({ categorySlug: category, status: "FILLED", ageDays: 95, contracts: [{ status: "COMPLETED", freelancer, bothReviews: true, paid: true }] }),
    plan({ categorySlug: category, status: "FILLED", ageDays: 40, contracts: [{ status: "ACTIVE", freelancer, openMilestone: "CHANGES_REQUESTED", approvedMilestones: 1, paid: true }] }),
    plan({ categorySlug: category, status: "FILLED", ageDays: 12, contracts: [{ status: "ACTIVE", freelancer, openMilestone: "IN_PROGRESS", approvedMilestones: 0 }] }),
    plan({ categorySlug: category, status: "OPEN", ageDays: 10, contracts: [{ status: "PENDING_ACCEPTANCE", freelancer }] }),
    plan({ categorySlug: category, status: "OPEN", ageDays: 4, forcedProposals: proposal("SUBMITTED") }),
    plan({ categorySlug: category, status: "OPEN", ageDays: 9, forcedProposals: proposal("SHORTLISTED") }),
    plan({ categorySlug: category, status: "OPEN", ageDays: 25, forcedProposals: proposal("REJECTED") }),
    plan({ categorySlug: category, status: "OPEN", ageDays: 7, forcedProposals: proposal("WITHDRAWN") }),
    plan({ categorySlug: category, status: "OPEN", ageDays: 2, forcedProposals: proposal("SUBMITTED") }),
  ];
}

/**
 * Whether the requested quantities leave room for the showcase scenarios:
 * each pinned contract replaces one of the planned contracts in the same
 * state, and the pinned jobs, proposals and reviews fit in the totals with
 * room for the rest of the marketplace.
 */
function showcaseFits(q: SeedQuantities, pinned: readonly JobPlan[]): boolean {
  const planned = contractStatusCounts(q.contracts, q.reviews);
  const needed = new Map<ContractPlanStatus, number>();
  for (const plan of pinned) for (const contract of plan.contracts) needed.set(contract.status, (needed.get(contract.status) ?? 0) + 1);
  for (const [status, count] of needed) if (planned[status] < count) return false;
  const reviews = pinned.reduce((sum, plan) => sum + plan.contracts.filter((contract) => contract.bothReviews).length * 2, 0);
  const proposals = pinned.reduce(
    (sum, plan) => sum + Math.max(plan.proposalTarget ?? 0, plan.forcedProposals.length + (plan.shortlisted ?? 0) + plan.contracts.length),
    0,
  );
  return q.jobs >= pinned.length + 4 && q.reviews >= reviews && q.proposals >= proposals + 10 && q.freelancers >= 12 && q.clients >= 3;
}

export function buildSeedWorld(input: SeedWorldInput): World {
  const q = input.quantities;
  validateSeedQuantities(q);
  const { anchor, taxonomy } = input;
  const profile = input.profile ?? DEVELOPMENT_WORLD_PROFILE;
  const rng = new Random(`forge-demo/${input.seed}`);
  const ids = new IdFactory(input.batchId);
  const usedNames = new Set<string>();
  const usage = newWritingUsage();
  const people: PeopleContext = { rng: rng.fork("people"), taxonomy, anchor, taken: input.taken, ages: "seed", usage };
  const world = emptyWorld(input.batchId, anchor);

  // Showcase accounts count towards the requested totals.
  const withShowcase = input.showcase !== null && q.freelancers >= 1 && q.clients >= 1;
  let showcaseFreelancer: WorldFreelancer | null = null;
  let showcaseClient: WorldClient | null = null;
  if (withShowcase && input.showcase) {
    const built = buildFreelancers(people, 1, Math.min(4, q.portfolioProjects), SHOWCASE_INDEX, usedNames, [
      {
        person: { ...SHOWCASE_PEOPLE.FREELANCER },
        createdAt: daysBefore(anchor, 330),
        categorySlug: showcaseCategory(taxonomy).slug,
        level: "EXPERT",
        years: 9,
        availability: "AVAILABLE",
        portfolioCount: Math.min(4, q.portfolioProjects),
      },
    ]);
    showcaseFreelancer = built.freelancers[0] ?? null;
    showcaseClient = buildClient(people, SHOWCASE_INDEX, usedNames, {
      ...SHOWCASE_PEOPLE.CLIENT,
      companyName: "Tidewell Logistics",
      size: "11_50",
      industryName: "Logistics and transport",
      createdAt: daysBefore(anchor, 340),
    });
    if (showcaseFreelancer) {
      showcaseFreelancer.id = input.showcase.freelancer;
      showcaseFreelancer.email = SHOWCASE_EMAILS.FREELANCER;
      showcaseFreelancer.showcase = true;
      showcaseFreelancer.visibility = "PUBLIC";
    }
    showcaseClient.id = input.showcase.client;
    showcaseClient.email = SHOWCASE_EMAILS.CLIENT;
    showcaseClient.showcase = true;
  }

  const showcasePortfolio = showcaseFreelancer?.portfolio.length ?? 0;
  const regular = buildFreelancers(people, q.freelancers - (showcaseFreelancer ? 1 : 0), Math.max(0, q.portfolioProjects - showcasePortfolio), 0, usedNames);
  const regularClients = buildClients(people, q.clients - (showcaseClient ? 1 : 0), 0, usedNames);
  world.freelancers = showcaseFreelancer ? [showcaseFreelancer, ...regular.freelancers] : regular.freelancers;
  world.clients = showcaseClient ? [showcaseClient, ...regularClients] : regularClients;

  const everyone = regular.freelancers;
  const byCategory = groupByCategory(everyone);
  const scenarios = showcaseFreelancer && showcaseClient ? showcasePlans(showcaseFreelancer, showcaseClient) : [];
  const pinned = showcaseFits(q, scenarios) ? scenarios : [];
  const plans = planJobs(rng.fork("plans"), { jobs: q.jobs, contracts: q.contracts, reviews: q.reviews, pinned });
  const market: MarketContext = { rng: rng.fork("market"), anchor, takenSlugs: input.takenSlugs, offPlatformPaymentRecords: profile.offPlatformPaymentRecords, usage };
  const openJobs = new Map<WorldClient, JobTemplate[]>();
  const jobClients = regularClients.length > 0 ? regularClients : world.clients;
  const jobs = plans.map((plan, index) => buildJob(market, index, plan, { clients: jobClients, taxonomy, openJobs }));

  const bothReviews = addContracts(market, world, jobs, plans, byCategory, everyone);
  const finishing = rng.fork("finish-jobs");
  jobs.forEach((job) => finalizeJob(finishing.fork(`job:${job.index}`), job, anchor, usage));

  jobs.forEach((job, index) => {
    for (const forced of plans[index]?.forcedProposals ?? []) addForcedProposal(market, job, forced.freelancer, forced.status);
  });
  // Showcase: proposals the client has already shortlisted (their own random stream, so other jobs are unaffected).
  const shortlisting: MarketContext = { ...market, rng: market.rng.fork("showcase-shortlist") };
  jobs.forEach((job, index) => {
    const wanted = plans[index]?.shortlisted ?? 0;
    if (wanted > 0) addProposals(shortlisting, job, wanted, byCategory, everyone, () => "SHORTLISTED");
  });
  const fixedTargets = new Map<WorldJob, number>();
  jobs.forEach((job, index) => {
    const target = plans[index]?.proposalTarget;
    if (target !== undefined) fixedTargets.set(job, target);
  });
  fillProposals(market, jobs, q.proposals, fixedTargets, byCategory, everyone);
  addInvitations(rng.fork("invitations"), world, jobs, everyone, Math.round(q.jobs * 0.12), 0.06);

  // Reviews: the showcase contracts get both, then client reviews, then freelancer reviews.
  const reviewRng = rng.fork("reviews");
  let reviews = 0;
  for (const contract of bothReviews) {
    for (const direction of ["CLIENT_TO_FREELANCER", "FREELANCER_TO_CLIENT"] as const) {
      if (reviews < q.reviews && addReview(reviewRng, contract, direction, anchor, usage)) reviews += 1;
    }
  }
  const completed = reviewRng.shuffle(world.contracts.filter((contract) => contract.status === "COMPLETED" && !bothReviews.includes(contract)));
  for (const direction of ["CLIENT_TO_FREELANCER", "FREELANCER_TO_CLIENT"] as const) {
    for (const contract of completed) {
      if (reviews >= q.reviews) break;
      if (addReview(reviewRng, contract, direction, anchor, usage)) reviews += 1;
    }
  }

  collectRecords(world, jobs);
  addSavedJobs(rng.fork("saved-jobs"), world, jobs, everyone, Math.round(q.freelancers * 1.2));
  if (showcaseFreelancer) addSavedJobs(rng.fork("saved-jobs-showcase"), world, jobs.filter((job) => job.status === "OPEN" && job.client !== showcaseClient), [showcaseFreelancer], world.savedJobs.length + 3);

  if (profile.memberships) {
    const memberships = buildMemberships(rng.fork("memberships"), [...world.clients, ...world.freelancers], input.pricing, anchor);
    world.subscriptions = memberships.subscriptions;
    world.transactions.push(...memberships.transactions);
  }

  assignIds(ids, world);
  finishActivity(rng, ids, world, q.messages, PROPOSAL_CONVERSATION_SHARE, q.notifications);
  return world;
}

// Additional batches -----------------------------------------------------------------------

export function buildGenerateWorld(input: GenerateWorldInput): World {
  const q = input.quantities;
  validateGenerateQuantities(q, input.existingClients.length);
  const { anchor, taxonomy } = input;
  const rng = new Random(`forge-demo/${input.seed}/generate`);
  const ids = new IdFactory(input.batchId);
  const usedNames = new Set<string>([...input.existingClients, ...input.existingFreelancers].map((user) => user.fullName));
  const usage = newWritingUsage();
  const people: PeopleContext = { rng: rng.fork("people"), taxonomy, anchor, taken: input.taken, ages: "generate", usage };
  const world = emptyWorld(input.batchId, anchor);
  world.existingClients = input.existingClients;
  world.existingFreelancers = input.existingFreelancers;

  const built = buildFreelancers(people, q.freelancers, Math.round(q.freelancers * 1.25), 0, usedNames);
  world.freelancers = built.freelancers;
  world.clients = buildClients(people, q.clients, 0, usedNames);
  const everyone = [...world.freelancers, ...input.existingFreelancers];
  const byCategory = groupByCategory(everyone);

  const planRng = rng.fork("plans");
  const plans: JobPlan[] = Array.from({ length: q.jobs }, () => ({
    contracts: [],
    forcedProposals: [],
    ageDays: planRng.float(0.05, 60),
    status: planRng.weighted<JobStatus>([
      ["OPEN", 80],
      ["PAUSED", 8],
      ["CLOSED", 12],
    ]),
  }));
  const market: MarketContext = { rng: rng.fork("market"), anchor, takenSlugs: input.takenSlugs, usage };
  const openJobs = new Map<WorldClient, JobTemplate[]>();
  const clients = [...world.clients, ...input.existingClients];
  const jobs = plans.map((plan, index) => buildJob(market, index, plan, { clients, taxonomy, openJobs }));
  const finishing = rng.fork("finish-jobs");
  jobs.forEach((job) => finalizeJob(finishing.fork(`job:${job.index}`), job, anchor, usage));
  const proposalRng = rng.fork("proposal-counts");
  for (const job of jobs) addProposals(market, job, proposalRng.int(0, 8), byCategory, everyone);
  addInvitations(rng.fork("invitations"), world, jobs, everyone, Math.round(q.jobs * 0.1), 0.05);

  collectRecords(world, jobs);
  addSavedJobs(rng.fork("saved-jobs"), world, jobs, world.freelancers, world.freelancers.length);
  const memberships = buildMemberships(rng.fork("memberships"), [...world.clients, ...world.freelancers], input.pricing, anchor);
  world.subscriptions = memberships.subscriptions;
  world.transactions.push(...memberships.transactions);

  assignIds(ids, world);
  finishActivity(rng, ids, world, Math.round(world.proposals.length * 0.4), 0.1, null);
  return world;
}
