import "server-only";
import type {
  BudgetType,
  EngagementType,
  ExperienceLevel,
  JobDuration,
  JobStatus,
  MilestoneStatus,
  ProposalStatus,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { uniqueSlug } from "@/lib/slug";
import { JOB_CLOSINGS, MULTI_HIRE_LINES } from "../content/catalog";
import { COMPANY_SIZE_BUDGET_FACTOR } from "../content/companies";
import {
  approvalFeedback,
  cancellationReason,
  contractTerms,
  declineReason,
  milestoneDescription,
  paymentReference,
  revisionNote,
  submissionNote,
} from "../content/contracts";
import { clientNote, coverLetter, invitationMessage } from "../content/proposals";
import { reviewComment, reviewRating } from "../content/reviews";
import type { JobTemplate } from "../content";
import type { Random } from "../random";
import type { Taxonomy, TaxonomySkill } from "../taxonomy";
import { addDays, addMs, between, DAY_MS, daysBefore, HOUR_MS, maxDate, minDate, MINUTE_MS } from "../time";
import { pickLeastUsed, type WritingUsage } from "../variety";
import type {
  StatusChange,
  WorldClient,
  WorldContract,
  WorldFreelancer,
  WorldInvitation,
  WorldJob,
  WorldMilestone,
  WorldPortfolio,
  WorldProposal,
  WorldReview,
  WorldSavedJob,
  WorldTransaction,
  WorldUser,
} from "../world";
import { ensureCreatedBefore } from "./people";
import { inClientVoice, NAMES_A_TEAM, yearsText } from "./text";

/**
 * Jobs, proposals, invitations, contracts, milestones, payment records,
 * reviews and saved jobs, built so every rule of the real services holds:
 * contracts come from accepted proposals, milestone states follow the
 * contract, reviews exist only on completed contracts, and each step
 * happens after the one before it.
 */

export type ContractPlanStatus = "COMPLETED" | "ACTIVE" | "PENDING_ACCEPTANCE" | "CANCELLED" | "DECLINED";

/** The state of an active contract's first milestone that is not approved yet. */
export type OpenMilestoneState = "IN_PROGRESS" | "SUBMITTED" | "CHANGES_REQUESTED";

export interface ContractPlan {
  status: ContractPlanStatus;
  freelancer?: WorldFreelancer;
  /** Showcase (ACTIVE): the state of the first milestone not yet approved. */
  openMilestone?: OpenMilestoneState;
  /** Showcase (ACTIVE): milestones approved before it (at most all but one). */
  approvedMilestones?: number;
  /** Showcase: approved milestones carry confirmed off-platform payment records (simulated earnings). */
  paid?: boolean;
  /** Showcase: both parties review the completed contract. */
  bothReviews?: boolean;
}

export interface JobPlan {
  contracts: ContractPlan[];
  client?: WorldClient;
  categorySlug?: string;
  status?: JobStatus;
  ageDays?: number;
  proposalTarget?: number;
  /** Showcase: proposals from other freelancers that the client has shortlisted (they count towards `proposalTarget`). */
  shortlisted?: number;
  forcedProposals: { freelancer: WorldFreelancer; status: Exclude<ProposalStatus, "ACCEPTED"> }[];
}

export interface MarketContext {
  rng: Random;
  anchor: Date;
  takenSlugs: Set<string>;
  /** Approved milestones may carry off-platform payment records (default true; the production seed turns them off). */
  offPlatformPaymentRecords?: boolean;
  /** The batch's writing so far, so job titles and review comments rarely repeat (one per world build). */
  usage: WritingUsage;
}

export const ACCEPTED_PLAN_STATUSES: ReadonlySet<ContractPlanStatus> = new Set(["COMPLETED", "ACTIVE", "CANCELLED"]);

const AGE_RANGE: Record<ContractPlanStatus, readonly [number, number]> = {
  COMPLETED: [40, 330],
  CANCELLED: [25, 300],
  ACTIVE: [8, 150],
  DECLINED: [6, 200],
  PENDING_ACCEPTANCE: [3, 40],
};

const MAX_OPEN_JOBS_PER_CLIENT = 12;
const MONTHLY_PROPOSAL_LIMIT = 50;
const PROPOSALS_PER_JOB_SOFT_CAP = 40;

/** Largest-remainder split of `total` by weight. */
export function splitByWeight<K extends string>(total: number, weights: Readonly<Record<K, number>>): Record<K, number> {
  const keys = Object.keys(weights) as K[];
  const sum = keys.reduce((acc, key) => acc + weights[key], 0);
  const exact = keys.map((key) => ({ key, value: sum > 0 ? (total * weights[key]) / sum : 0 }));
  const result = Object.fromEntries(exact.map(({ key, value }) => [key, Math.floor(value)])) as Record<K, number>;
  let left = total - keys.reduce((acc, key) => acc + result[key], 0);
  for (const { key } of [...exact].sort((a, b) => (b.value % 1) - (a.value % 1))) {
    if (left <= 0) break;
    result[key] += 1;
    left -= 1;
  }
  return result;
}

/** How many contracts end up in each state (enough completed ones to carry every review). */
export function contractStatusCounts(contracts: number, reviews: number): Record<ContractPlanStatus, number> {
  const completed = Math.min(contracts, Math.max(Math.round(contracts * 0.56), Math.ceil(reviews / 2)));
  const rest = splitByWeight(contracts - completed, { ACTIVE: 22, PENDING_ACCEPTANCE: 8, CANCELLED: 7, DECLINED: 7 });
  return { COMPLETED: completed, ...rest };
}

// Plans ------------------------------------------------------------------------------------

function noContractStatus(rng: Random, ageDays: number): JobStatus {
  if (ageDays <= 30) return rng.weighted<JobStatus>([["OPEN", 88], ["PAUSED", 6], ["CLOSED", 6]]);
  if (ageDays <= 90) return rng.weighted<JobStatus>([["OPEN", 55], ["PAUSED", 10], ["CLOSED", 35]]);
  return rng.weighted<JobStatus>([["OPEN", 15], ["PAUSED", 5], ["CLOSED", 80]]);
}

function baseAgeDays(rng: Random): number {
  return rng.weighted<() => number>([
    [() => rng.float(0.05, 30), 45],
    [() => rng.float(30, 90), 25],
    [() => rng.float(90, 330), 30],
  ])();
}

/**
 * Turns quantities into one plan per job: which jobs get contracts (and in
 * which state), how old each job is and what status it ends in. Pinned plans
 * (showcase scenarios) come first and count towards the totals.
 */
export function planJobs(rng: Random, options: { jobs: number; contracts: number; reviews: number; pinned: JobPlan[] }): JobPlan[] {
  const counts = contractStatusCounts(options.contracts, options.reviews);
  for (const plan of options.pinned) for (const contract of plan.contracts) counts[contract.status] = Math.max(0, counts[contract.status] - 1);
  const statuses: ContractPlanStatus[] = rng.shuffle(
    (Object.keys(counts) as ContractPlanStatus[]).flatMap((status) => Array.from({ length: counts[status] }, () => status)),
  );
  const pinnedContracts = options.pinned.reduce((sum, plan) => sum + plan.contracts.length, 0);
  const remainingContracts = Math.max(0, options.contracts - pinnedContracts);
  const freeJobs = Math.max(0, options.jobs - options.pinned.length);

  // A few accepted contracts are second hires on a job that already has one.
  const secondHireCandidates = statuses.filter((status) => status === "COMPLETED" || status === "ACTIVE").length;
  let secondHires = Math.min(Math.floor(remainingContracts * 0.08), secondHireCandidates);
  while (remainingContracts - secondHires > freeJobs && secondHires < secondHireCandidates) secondHires += 1;

  const plans: JobPlan[] = options.pinned.map((plan) => ({ ...plan }));
  const extras: ContractPlanStatus[] = [];
  const primaries: ContractPlanStatus[] = [];
  for (const status of statuses) {
    if (secondHires > 0 && (status === "COMPLETED" || status === "ACTIVE")) {
      extras.push(status);
      secondHires -= 1;
    } else {
      primaries.push(status);
    }
  }
  for (let index = 0; index < freeJobs; index += 1) {
    const status = primaries[index];
    plans.push({ contracts: status ? [{ status }] : [], forcedProposals: [] });
  }
  const hiringPlans = plans.filter(
    (plan) => plan.contracts.length > 0 && plan.contracts.every((contract) => ACCEPTED_PLAN_STATUSES.has(contract.status)) && !plan.client,
  );
  for (const status of extras) {
    const target = hiringPlans.length > 0 ? rng.pick(hiringPlans) : null;
    if (target) target.contracts.push({ status });
  }

  for (const plan of plans) {
    if (plan.ageDays === undefined) {
      if (plan.contracts.length === 0) {
        plan.ageDays = baseAgeDays(rng);
      } else {
        const low = Math.max(...plan.contracts.map((contract) => AGE_RANGE[contract.status][0]));
        const high = Math.max(low + 1, ...plan.contracts.map((contract) => AGE_RANGE[contract.status][1]));
        plan.ageDays = rng.float(low, high);
      }
    }
    if (!plan.status) plan.status = planStatus(rng, plan);
  }
  return [...plans.slice(0, options.pinned.length), ...rng.shuffle(plans.slice(options.pinned.length))];
}

function planStatus(rng: Random, plan: JobPlan): JobStatus {
  const ageDays = plan.ageDays ?? 0;
  const hires = plan.contracts.filter((contract) => ACCEPTED_PLAN_STATUSES.has(contract.status)).length;
  if (hires > 0) {
    const openShare = ageDays < 60 ? 35 : 15;
    return rng.weighted<JobStatus>([["FILLED", 100 - openShare - 5], ["OPEN", openShare], ["PAUSED", 5]]);
  }
  if (plan.contracts.some((contract) => contract.status === "PENDING_ACCEPTANCE")) return "OPEN";
  if (plan.contracts.some((contract) => contract.status === "DECLINED")) {
    return rng.weighted<JobStatus>([["OPEN", 70], ["CLOSED", 20], ["PAUSED", 10]]);
  }
  return noContractStatus(rng, ageDays);
}

// Jobs -------------------------------------------------------------------------------------

const LEVEL_WEIGHTS: readonly (readonly [ExperienceLevel, number])[] = [
  ["ENTRY", 20],
  ["INTERMEDIATE", 50],
  ["EXPERT", 30],
];
const FIXED_LEVEL_FACTOR: Record<ExperienceLevel, number> = { ENTRY: 0.6, INTERMEDIATE: 1, EXPERT: 1.6 };
const HOURLY_LEVEL_FACTOR: Record<ExperienceLevel, number> = { ENTRY: 0.7, INTERMEDIATE: 1, EXPERT: 1.4 };

function roundRupees(value: number): number {
  const step = value >= 20000 ? 1000 : value >= 5000 ? 500 : 100;
  return Math.max(100, Math.round(value / step) * step);
}

function roundHourly(value: number): number {
  return Math.max(100, Math.round(value / 50) * 50);
}

function engagementFor(rng: Random, duration: JobDuration): EngagementType {
  switch (duration) {
    case "LESS_THAN_1_MONTH":
      return rng.chance(0.85) ? "ONE_TIME" : "SHORT_TERM";
    case "ONE_TO_THREE_MONTHS":
      return rng.chance(0.7) ? "SHORT_TERM" : "ONE_TIME";
    case "THREE_TO_SIX_MONTHS":
      return rng.chance(0.6) ? "LONG_TERM" : "SHORT_TERM";
    case "MORE_THAN_SIX_MONTHS":
      return "LONG_TERM";
  }
}

function bulletList(items: readonly string[]): string {
  return items.map((item) => `- ${item}`).join("\n");
}

/** An opening that asks for experience never goes on an entry-level job; repetition comes after that. */
const MISFIT_SUMMARY_WEIGHT = 1_000_000_000;
/** Below repetition among open jobs: a SOLO client's job prefers an opening that names no colleagues. */
const TEAM_SUMMARY_WEIGHT = 1_000;

/**
 * The opening paragraph of a job description, which is also the excerpt on its
 * card. An OPEN job takes the one the fewest open jobs of the batch use, and
 * every job the one the fewest jobs use, so listings and related jobs rarely
 * open alike; one that asks for experience (`ASKS_EXPERIENCE`) is never picked
 * for an entry-level job while another remains, and a person hiring for
 * themselves prefers one that names no colleagues (`NAMES_A_TEAM`). One random
 * draw, like `Random.pick`.
 */
function jobSummary(rng: Random, job: Pick<WorldJob, "client" | "template" | "status" | "experienceLevel">, usage: WritingUsage): string {
  const open = job.status === "OPEN";
  const solo = job.client.companySize === "SOLO";
  const summary = pickLeastUsed(
    rng,
    job.template.summaries,
    (candidate) =>
      (job.experienceLevel === "ENTRY" && ASKS_EXPERIENCE.test(candidate) ? MISFIT_SUMMARY_WEIGHT : 0) +
      (open ? usage.openJobSummaries.of(candidate) * OPEN_TITLE_WEIGHT : 0) +
      (solo && NAMES_A_TEAM.test(candidate) ? TEAM_SUMMARY_WEIGHT : 0) +
      usage.jobSummaries.of(candidate),
  );
  usage.jobSummaries.add(summary);
  if (open) usage.openJobSummaries.add(summary);
  return summary;
}

/**
 * The job's description in its client's voice: a person hiring for themselves
 * (SOLO) writes "About me" and "What I'm looking for" and never "we" in the
 * closing lines, a company "About us" and "What we're looking for". The lines
 * are filtered before each single pick, so the draws stay the same.
 */
export function jobDescription(
  rng: Random,
  job: Pick<WorldJob, "client" | "template" | "scope" | "deliverables" | "requirements" | "freelancersNeeded" | "status" | "experienceLevel">,
  usage: WritingUsage,
): string {
  const solo = job.client.companySize === "SOLO";
  const voiced = (lines: readonly string[]) => {
    const fitting = lines.filter((line) => inClientVoice(line, solo));
    return fitting.length > 0 ? fitting : lines;
  };
  const parts = [jobSummary(rng, job, usage)];
  if (rng.chance(0.5) && job.client.description) {
    parts.push(`${solo ? "About me" : "About us"}: ${job.client.description}`);
  }
  parts.push(`What you'll work on:\n${bulletList(job.scope)}`);
  parts.push(`Deliverables:\n${bulletList(job.deliverables)}`);
  parts.push(`${solo ? "What I'm looking for" : "What we're looking for"}:\n${bulletList(job.requirements)}`);
  if (job.freelancersNeeded > 1) parts.push(rng.pick(voiced(MULTI_HIRE_LINES)).replace("{n}", String(job.freelancersNeeded)));
  parts.push(rng.pick(voiced(JOB_CLOSINGS)));
  return parts.join("\n\n").slice(0, LIMITS.job.descriptionMax);
}

/** Requirements that ask for experience ("Payroll experience in India", "Hired engineers before"): left out of entry-level jobs. */
export const ASKS_FOR_EXPERIENCE =
  /\b(experience|experienced|expertise|expert|senior|years?|before|previous|previously|several|at least|track record|proven|shipped|published|delivered|hired|managed|drafted|done)\b/i;

/** The first `keep` items, then each later one with probability `chance`, in order: jobs from one template list different parts of it. */
function someOf(rng: Random, items: readonly string[], keep: number, chance = 0.75): string[] {
  return items.filter((_, position) => position < keep || rng.chance(chance));
}

/** Whether a template's fixed lines (work, deliverables, requirements) name colleagues, which a SOLO client has none of. */
function namesColleagues(template: JobTemplate): boolean {
  return [...template.scope, ...template.deliverables, ...template.requirements].some((line) => NAMES_A_TEAM.test(line));
}

/** The first list that is not empty (the last one otherwise). */
function firstNonEmpty<T>(lists: readonly (readonly T[])[]): readonly T[] {
  return lists.find((list) => list.length > 0) ?? lists[lists.length - 1] ?? [];
}

/** Puts uses by OPEN jobs first, then a title the job contradicts (`fitsJob`), then uses by any job. */
const OPEN_TITLE_WEIGHT = 1_000_000;
const MISFIT_WEIGHT = 1_000;
/** Titles that say the work continues: they suit long-term jobs only. */
export const SAYS_ONGOING = /\b(ongoing|long[- ]term|part-time|monthly|weekly|retainer|a (?:week|month))\b/i;
/** Titles that set a limited term ("interim", "the next few months", "a three-month launch", "one-off"): never on long-term work. */
export const SETS_LIMITED_TERM =
  /\b(interim|temporary|one-off|(?:next|a) few (?:weeks|months)|(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[- ](?:weeks?|months?))\b/i;
/** Titles that ask for experience: never on an entry-level job, and "senior" only on an expert-level one. */
const ASKS_EXPERIENCE = /\b(experienced|expert|senior)\b/i;
const ASKS_SENIOR = /\bsenior\b/i;

/** Whether nothing in the title contradicts the job's engagement or experience level (shown beside it). */
function fitsJob(title: string, engagement: EngagementType, level: ExperienceLevel): boolean {
  if (engagement !== "LONG_TERM" && SAYS_ONGOING.test(title)) return false;
  if (engagement === "LONG_TERM" && SETS_LIMITED_TERM.test(title)) return false;
  if (level === "ENTRY" && ASKS_EXPERIENCE.test(title)) return false;
  return level === "EXPERT" || !ASKS_SENIOR.test(title);
}

/**
 * A title variant of the template, as its client wrote it. An OPEN job takes
 * one that no other open job of the batch uses yet, and every job the one the
 * fewest jobs use, so listings rarely repeat a title; a title the job
 * contradicts (work that continues on a job that does not, a limited term on
 * long-term work, experience an entry-level job does not ask for) comes last.
 */
function jobTitle(rng: Random, titles: readonly string[], engagement: EngagementType, level: ExperienceLevel, open: boolean, usage: WritingUsage): string {
  const title = pickLeastUsed(
    rng,
    titles,
    (candidate) =>
      (open ? usage.openJobTitles.of(candidate) * OPEN_TITLE_WEIGHT : 0) +
      (fitsJob(candidate, engagement, level) ? 0 : MISFIT_WEIGHT) +
      usage.jobTitles.of(candidate),
  );
  usage.jobTitles.add(title);
  if (open) usage.openJobTitles.add(title);
  return title.slice(0, LIMITS.job.titleMax);
}

function chooseClient(rng: Random, clients: readonly WorldClient[], categorySlug: string, createdAt: Date, openJobs: Map<WorldClient, JobTemplate[]>, status: JobStatus): WorldClient {
  const limit = createdAt.getTime() - DAY_MS;
  const eligible = clients.filter(
    (client) => client.createdAt.getTime() <= limit && (status !== "OPEN" || (openJobs.get(client)?.length ?? 0) < MAX_OPEN_JOBS_PER_CLIENT),
  );
  const preferred = eligible.filter((client) => client.categories.some((category) => category.slug === categorySlug));
  if (preferred.length > 0 && rng.chance(0.75)) return rng.pick(preferred);
  if (eligible.length > 0) return rng.pick(eligible);
  const fallback = rng.pick(clients);
  ensureCreatedBefore(fallback, createdAt, rng);
  return fallback;
}

export interface JobDependencies {
  clients: readonly WorldClient[];
  taxonomy: Taxonomy;
  /** The templates of each client's OPEN jobs so far: no client gets more than a dozen, or two from one template. */
  openJobs: Map<WorldClient, JobTemplate[]>;
}

export function buildJob(context: MarketContext, index: number, plan: JobPlan, deps: JobDependencies): WorldJob {
  const rng = context.rng.fork(`job:${index}`);
  const status = plan.status ?? "OPEN";
  const { clients, taxonomy, openJobs } = deps;
  const category =
    (plan.categorySlug ? taxonomy.categoryBySlug.get(plan.categorySlug) : undefined) ??
    rng.weighted(taxonomy.categories.map((candidate) => [candidate, candidate.weight] as const));
  const createdAt = daysBefore(context.anchor, plan.ageDays ?? 1);
  const client = plan.client ?? chooseClient(rng, clients, category.slug, createdAt, openJobs, status);
  if (plan.client) ensureCreatedBefore(plan.client, createdAt, rng);

  const content = category.content;
  // A template that names a head count goes only to clients of that size; a
  // client's OPEN jobs come from different templates, and a person hiring for
  // themselves (SOLO) takes one that names no colleagues while one remains.
  // Filtering before the single pick keeps the draws the same.
  const sized = content.jobs.filter((candidate) => !candidate.companySizes || candidate.companySizes.includes(client.companySize));
  const openTemplates = status === "OPEN" ? (openJobs.get(client) ?? []) : [];
  const unused = sized.filter((candidate) => !openTemplates.includes(candidate));
  const voiced = client.companySize === "SOLO" ? unused.filter((candidate) => !namesColleagues(candidate)) : unused;
  const template = rng.pick(firstNonEmpty([voiced, unused, sized, content.jobs]));
  if (status === "OPEN") openJobs.set(client, [...openTemplates, template]);
  const duration = rng.pick(template.durations);
  const engagement = engagementFor(rng, duration);
  const level =
    client.preferredExperience && rng.chance(0.6) ? client.preferredExperience : rng.weighted(LEVEL_WEIGHTS);
  const title = jobTitle(rng, template.titles, engagement, level, status === "OPEN", context.usage);
  // Jobs from one template list different parts of it, drawn from their own
  // stream; an entry-level job leaves out requirements that ask for experience.
  const parts = rng.fork("parts");
  const scope = someOf(parts, template.scope, 2);
  const deliverables = someOf(parts, template.deliverables, 1);
  const forLevel = level === "ENTRY" ? template.requirements.filter((line) => !ASKS_FOR_EXPERIENCE.test(line)) : template.requirements;
  const requirements = someOf(parts, forLevel.length > 0 ? forLevel : template.requirements, 1);
  const skills = new Map<string, TaxonomySkill>();
  for (const slug of template.skills) {
    const skill = taxonomy.skillBySlug.get(slug);
    if (skill) skills.set(skill.slug, skill);
  }
  for (const skill of rng.sample(category.skills, rng.int(0, 2))) skills.set(skill.slug, skill);
  if (skills.size === 0) for (const skill of rng.sample(category.skills, 3)) skills.set(skill.slug, skill);

  let budgetType: BudgetType =
    template.budgetType === "EITHER" ? (rng.chance(0.6) ? "FIXED" : "HOURLY") : template.budgetType;
  if (budgetType === "FIXED" && !template.fixed) budgetType = "HOURLY";
  if (budgetType === "HOURLY" && !template.hourly) budgetType = "FIXED";
  const sizeFactor = COMPANY_SIZE_BUDGET_FACTOR[client.companySize];
  let budgetMin: number;
  let budgetMax: number;
  if (budgetType === "FIXED") {
    const [low, high] = template.fixed ?? [10000, 50000];
    const center = rng.float(low, high) * FIXED_LEVEL_FACTOR[level] * sizeFactor;
    if (rng.chance(0.5)) {
      budgetMin = roundRupees(center);
      budgetMax = budgetMin;
    } else {
      budgetMin = roundRupees(center * 0.8);
      budgetMax = Math.max(budgetMin, roundRupees(center * 1.2));
    }
  } else {
    const [low, high] = template.hourly ?? [400, 1200];
    const rate = rng.float(low, high) * HOURLY_LEVEL_FACTOR[level] * Math.sqrt(sizeFactor);
    budgetMin = roundHourly(rate * 0.85);
    budgetMax = Math.max(budgetMin, roundHourly(rate * 1.2));
  }

  const publishedAt = minDate(addMs(createdAt, rng.int(5, 180) * MINUTE_MS), daysBefore(context.anchor, 2 / (24 * 60)));
  let slug = uniqueSlug(title, rng.base36(6));
  while (context.takenSlugs.has(slug)) slug = uniqueSlug(title, rng.base36(6));
  context.takenSlugs.add(slug);

  const job: WorldJob = {
    id: null,
    index,
    createdAt,
    client,
    category,
    content,
    template,
    title,
    slug,
    description: "",
    scope,
    deliverables,
    requirements,
    skills: [...skills.values()].slice(0, LIMITS.job.skillsMax),
    budgetType,
    budgetMin: budgetMin * 100,
    budgetMax: budgetMax * 100,
    experienceLevel: level,
    duration,
    engagement,
    freelancersNeeded: 1,
    status,
    publishedAt,
    closedAt: null,
    pausedAt: null,
    updatedAt: publishedAt,
    viewCount: 0,
    proposals: [],
    contracts: [],
    invitations: [],
  };
  return job;
}

// Timing helpers ---------------------------------------------------------------------------

/** Scales a chain of steps (days) so it ends by `latest`. */
function chain(start: Date, steps: number[], latest: Date): Date[] {
  const room = Math.max(0, latest.getTime() - start.getTime()) / DAY_MS;
  const total = steps.reduce((sum, step) => sum + step, 0);
  const factor = total > room * 0.95 && total > 0 ? (room * 0.95) / total : 1;
  const out: Date[] = [];
  let cursor = start;
  for (const step of steps) {
    cursor = addDays(cursor, step * factor);
    out.push(cursor);
  }
  return out;
}

function istMonthKey(date: Date): string {
  const local = new Date(date.getTime() + 330 * MINUTE_MS);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}`;
}

function withinMonthlyLimit(freelancer: WorldFreelancer, at: Date): boolean {
  return (freelancer.proposalsByMonth.get(istMonthKey(at)) ?? 0) < MONTHLY_PROPOSAL_LIMIT;
}

function countProposal(freelancer: WorldFreelancer, at: Date): void {
  const key = istMonthKey(at);
  freelancer.proposalsByMonth.set(key, (freelancer.proposalsByMonth.get(key) ?? 0) + 1);
}

const DELIVERY_DAYS: Record<JobDuration, readonly [number, number]> = {
  LESS_THAN_1_MONTH: [5, 28],
  ONE_TO_THREE_MONTHS: [21, 90],
  THREE_TO_SIX_MONTHS: [60, 180],
  MORE_THAN_SIX_MONTHS: [120, 365],
};

const WORK_DAYS: Record<JobDuration, readonly [number, number]> = {
  LESS_THAN_1_MONTH: [7, 30],
  ONE_TO_THREE_MONTHS: [20, 80],
  THREE_TO_SIX_MONTHS: [45, 150],
  MORE_THAN_SIX_MONTHS: [90, 240],
};

const DEADLINE_DAYS: Record<JobDuration, readonly [number, number]> = {
  LESS_THAN_1_MONTH: [21, 30],
  ONE_TO_THREE_MONTHS: [45, 90],
  THREE_TO_SIX_MONTHS: [100, 180],
  MORE_THAN_SIX_MONTHS: [200, 300],
};

// Proposals --------------------------------------------------------------------------------

function sharedSkillNames(job: WorldJob, freelancer: WorldFreelancer): string[] {
  const owned = new Set(freelancer.skills.map((skill) => skill.slug));
  const shared = job.skills.filter((skill) => owned.has(skill.slug)).map((skill) => skill.name);
  return (shared.length > 0 ? shared : freelancer.skills.map((skill) => skill.name)).slice(0, 3);
}

function bidFor(rng: Random, job: WorldJob, freelancer: WorldFreelancer): number {
  if (job.budgetType === "FIXED") {
    const rupees = rng.float((job.budgetMin / 100) * 0.85, (job.budgetMax / 100) * 1.1);
    return roundRupees(rupees) * 100;
  }
  let rate = (freelancer.rate / 100) * rng.float(0.9, 1.05);
  const low = (job.budgetMin / 100) * 0.8;
  const high = (job.budgetMax / 100) * 1.25;
  if (rate < low || rate > high) rate = (rate + (job.budgetMin + job.budgetMax) / 200) / 2;
  return roundHourly(rate) * 100;
}

function relevantPortfolio(job: WorldJob, freelancer: WorldFreelancer, before: Date): WorldPortfolio[] {
  const jobSkills = new Set(job.skills.map((skill) => skill.slug));
  return freelancer.portfolio.filter(
    (project) => project.createdAt.getTime() < before.getTime() && project.skills.some((skill) => jobSkills.has(skill.slug)),
  );
}

function newProposal(rng: Random, job: WorldJob, freelancer: WorldFreelancer, at: Date): WorldProposal {
  const [minDays, maxDays] = DELIVERY_DAYS[job.duration];
  const deliveryDays = rng.int(minDays, maxDays);
  const portfolio = rng.chance(0.6) ? rng.sample(relevantPortfolio(job, freelancer, at), rng.int(1, 2)) : [];
  const letter = coverLetter(rng, {
    jobTitle: job.title,
    clientFirstName: job.client.firstName,
    freelancerFirstName: freelancer.firstName,
    skills: sharedSkillNames(job, freelancer),
    years: yearsText(freelancer.years),
    scope: job.scope.slice(0, 2),
    deliverableNoun: job.template.deliverableNoun,
    deliveryDays,
    budgetType: job.budgetType,
    hoursPerWeek: job.engagement === "LONG_TERM" ? rng.pick([20, 25, 30, 40]) : rng.pick([10, 15, 20]),
    availability: freelancer.availability,
    portfolioTitle: portfolio[0]?.title ?? null,
  });
  countProposal(freelancer, at);
  return {
    id: null,
    createdAt: at,
    updatedAt: at,
    job,
    freelancer,
    status: "SUBMITTED",
    history: [{ status: "SUBMITTED", at, by: freelancer }],
    coverLetter: letter.slice(0, LIMITS.proposal.coverLetterMax),
    bidAmount: bidFor(rng, job, freelancer),
    deliveryDays,
    portfolioRefs: portfolio,
    clientNote: null,
    invitation: null,
    contract: null,
  };
}

function pushStatus(proposal: WorldProposal, status: ProposalStatus, at: Date, by: WorldUser): void {
  proposal.status = status;
  proposal.history.push({ status, at, by });
  proposal.updatedAt = at;
}

const PROPOSAL_MIX: Record<JobStatus, readonly (readonly [Exclude<ProposalStatus, "ACCEPTED">, number])[]> = {
  FILLED: [["SUBMITTED", 15], ["SHORTLISTED", 7], ["REJECTED", 70], ["WITHDRAWN", 8]],
  OPEN: [["SUBMITTED", 62], ["SHORTLISTED", 18], ["REJECTED", 12], ["WITHDRAWN", 8]],
  PAUSED: [["SUBMITTED", 65], ["SHORTLISTED", 20], ["REJECTED", 8], ["WITHDRAWN", 7]],
  CLOSED: [["SUBMITTED", 35], ["SHORTLISTED", 10], ["REJECTED", 45], ["WITHDRAWN", 10]],
  DRAFT: [["SUBMITTED", 100]],
};

/** A proposal on an open job sent less than this long ago is usually still waiting for the client (FRESH_PROPOSAL_MIX). */
const FRESH_PROPOSAL_DAYS = 2;
const FRESH_PROPOSAL_MIX: readonly (readonly [Exclude<ProposalStatus, "ACCEPTED">, number])[] = [["SUBMITTED", 84], ["SHORTLISTED", 10], ["REJECTED", 3], ["WITHDRAWN", 3]];

/** The final status of a proposal sent at `at` (one draw): recent ones on an open job mostly still wait for an answer. */
function proposalStatus(rng: Random, job: WorldJob, at: Date, anchor: Date): Exclude<ProposalStatus, "ACCEPTED"> {
  const fresh = job.status === "OPEN" && anchor.getTime() - at.getTime() < FRESH_PROPOSAL_DAYS * DAY_MS;
  return rng.weighted(fresh ? FRESH_PROPOSAL_MIX : PROPOSAL_MIX[job.status]);
}

/** A moment in (from, to], or null when the window is empty. */
function within(rng: Random, from: Date, to: Date, skew = 1): Date | null {
  if (to.getTime() <= from.getTime()) return null;
  return between(() => rng.next(), from, to, skew);
}

/** Applies a final status to a fresh proposal with believable history times (it stays SUBMITTED when there is no room). */
function settleProposal(rng: Random, proposal: WorldProposal, status: Exclude<ProposalStatus, "ACCEPTED">, anchor: Date): void {
  if (status === "SUBMITTED") return;
  const job = proposal.job;
  const latest = daysBefore(anchor, 5 / (24 * 60));
  const created = proposal.createdAt;
  if (status === "WITHDRAWN") {
    const at = within(rng, addMs(created, 30 * MINUTE_MS), minDate(addDays(created, 6), latest));
    if (at) pushStatus(proposal, "WITHDRAWN", at, proposal.freelancer);
    return;
  }
  const decisionEnd = job.closedAt ? minDate(addDays(job.closedAt, 2), latest) : latest;
  if (status === "SHORTLISTED" || rng.chance(0.3)) {
    const at = within(rng, addMs(created, HOUR_MS), minDate(addDays(created, 5), decisionEnd));
    if (at) {
      pushStatus(proposal, "SHORTLISTED", at, job.client);
      proposal.clientNote = clientNote(rng);
    }
  }
  if (status === "REJECTED") {
    const after = addMs(proposal.updatedAt, HOUR_MS);
    const from = job.status === "FILLED" && job.closedAt ? maxDate(job.closedAt, after) : after;
    const at = within(rng, from, minDate(addDays(from, 10), decisionEnd));
    if (at) pushStatus(proposal, "REJECTED", at, job.client);
  }
}

/** When proposals could still arrive for a job. */
function proposalWindowEnd(job: WorldJob, anchor: Date): Date {
  const latest = daysBefore(anchor, 10 / (24 * 60));
  if (job.status === "FILLED" || job.status === "CLOSED") return minDate(job.closedAt ?? latest, latest);
  if (job.status === "PAUSED") return minDate(job.pausedAt ?? latest, latest);
  return latest;
}

function candidateOrder(rng: Random, job: WorldJob, byCategory: Map<string, WorldFreelancer[]>, everyone: readonly WorldFreelancer[]): WorldFreelancer[] {
  const same = rng.shuffle(byCategory.get(job.category.slug) ?? []);
  const related = job.content.related.flatMap((slug) => byCategory.get(slug) ?? []);
  const seen = new Set<WorldFreelancer>(same);
  const ordered = [...same];
  const add = (freelancer: WorldFreelancer) => {
    if (seen.has(freelancer)) return;
    seen.add(freelancer);
    ordered.push(freelancer);
  };
  for (const freelancer of rng.shuffle(related)) add(freelancer);
  if (rng.chance(0.15) || ordered.length < 12) for (const freelancer of rng.shuffle(everyone)) add(freelancer);
  return ordered;
}

/**
 * Share of a job's proposals it has drawn after `openDays` days: newer jobs get
 * fewer, but a job a few hours old still gets about half an older job's share,
 * so the newest listings (the home page preview) show some activity.
 */
function proposalAgeFactor(openDays: number): number {
  return Math.min(1, 0.5 + Math.max(0, openDays) / 10);
}

/** Proposal targets per job: `total` spread by popularity, newer jobs getting fewer. */
export function allocateProposals(
  rng: Random,
  jobs: readonly WorldJob[],
  total: number,
  fixed: Map<WorldJob, number>,
  freelancerCount: number,
  anchor: Date,
): Map<WorldJob, number> {
  const targets = new Map<WorldJob, number>();
  let remaining = total;
  for (const [job, count] of fixed) {
    targets.set(job, count);
    remaining -= count;
  }
  const open = jobs.filter((job) => !fixed.has(job));
  const statusFactor: Record<JobStatus, number> = { FILLED: 1.3, CLOSED: 1, OPEN: 1, PAUSED: 0.8, DRAFT: 0 };
  const weights = open.map((job) => {
    const openDays = Math.max(0, (proposalWindowEnd(job, anchor).getTime() - job.publishedAt.getTime()) / DAY_MS);
    return rng.float(0.4, 1.6) * statusFactor[job.status] * proposalAgeFactor(openDays);
  });
  const hardCap = (job: WorldJob) => Math.max(0, freelancerCount - job.contracts.length);
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  open.forEach((job, position) => {
    const share = weightSum > 0 ? Math.floor((remaining * (weights[position] ?? 0)) / weightSum) : 0;
    targets.set(job, Math.min(share, PROPOSALS_PER_JOB_SOFT_CAP, hardCap(job)));
  });
  let left = total - [...targets.values()].reduce((sum, count) => sum + count, 0);
  for (const cap of [PROPOSALS_PER_JOB_SOFT_CAP, Number.POSITIVE_INFINITY]) {
    let progress = true;
    while (left > 0 && progress) {
      progress = false;
      for (const job of rng.shuffle(open)) {
        if (left <= 0) break;
        const current = targets.get(job) ?? 0;
        if (current < Math.min(cap, hardCap(job))) {
          targets.set(job, current + 1);
          left -= 1;
          progress = true;
        }
      }
    }
  }
  return targets;
}

/** Adds `count` proposals to a job from freelancers who fit it. */
export function addProposals(
  context: MarketContext,
  job: WorldJob,
  count: number,
  byCategory: Map<string, WorldFreelancer[]>,
  everyone: readonly WorldFreelancer[],
  statusOf?: (rng: Random) => Exclude<ProposalStatus, "ACCEPTED">,
): WorldProposal[] {
  const rng = context.rng.fork(`proposals:${job.index}`);
  const used = new Set(job.proposals.map((proposal) => proposal.freelancer));
  for (const invitation of job.invitations) used.add(invitation.freelancer);
  const start = addMs(job.publishedAt, 20 * MINUTE_MS);
  const end = proposalWindowEnd(job, context.anchor);
  if (end.getTime() <= start.getTime()) return [];
  const order = candidateOrder(rng, job, byCategory, everyone);
  const created: WorldProposal[] = [];
  for (let slot = 0; slot < count; slot += 1) {
    const at = between(() => rng.next(), start, end, 1.8);
    let chosen = order.find(
      (freelancer) => !used.has(freelancer) && freelancer.createdAt.getTime() < at.getTime() - HOUR_MS && withinMonthlyLimit(freelancer, at),
    );
    if (!chosen) {
      chosen = order.find((freelancer) => !used.has(freelancer) && !freelancer.existing && withinMonthlyLimit(freelancer, at));
      if (chosen) ensureCreatedBefore(chosen, at, rng);
    }
    if (!chosen) break;
    used.add(chosen);
    const proposal = newProposal(rng, job, chosen, at);
    const status = statusOf ? statusOf(rng) : proposalStatus(rng, job, at, context.anchor);
    settleProposal(rng, proposal, status, context.anchor);
    job.proposals.push(proposal);
    created.push(proposal);
  }
  return created;
}

/** A pinned proposal (showcase) with a given final status. */
export function addForcedProposal(context: MarketContext, job: WorldJob, freelancer: WorldFreelancer, status: Exclude<ProposalStatus, "ACCEPTED">): WorldProposal | null {
  if (job.proposals.some((proposal) => proposal.freelancer === freelancer)) return null;
  const rng = context.rng.fork(`forced:${job.index}:${freelancer.key}`);
  const end = proposalWindowEnd(job, context.anchor);
  const start = addMs(job.publishedAt, 30 * MINUTE_MS);
  if (end.getTime() <= start.getTime()) return null;
  const at = between(() => rng.next(), start, end);
  ensureCreatedBefore(freelancer, at, rng);
  const proposal = newProposal(rng, job, freelancer, at);
  settleProposal(rng, proposal, status, context.anchor);
  job.proposals.push(proposal);
  return proposal;
}

// Contracts --------------------------------------------------------------------------------

function contractFreelancer(rng: Random, job: WorldJob, byCategory: Map<string, WorldFreelancer[]>, everyone: readonly WorldFreelancer[], at: Date): WorldFreelancer | null {
  const taken = new Set(job.contracts.map((contract) => contract.freelancer));
  for (const proposal of job.proposals) taken.add(proposal.freelancer);
  const levelOk = (freelancer: WorldFreelancer) =>
    job.experienceLevel === "ENTRY" || freelancer.level !== "ENTRY" || rng.chance(0.2);
  const pool = candidateOrder(rng, job, byCategory, everyone).filter((freelancer) => !taken.has(freelancer));
  const ready = pool.find((freelancer) => freelancer.createdAt.getTime() < at.getTime() - HOUR_MS && levelOk(freelancer) && withinMonthlyLimit(freelancer, at));
  if (ready) return ready;
  const fallback = pool.find((freelancer) => !freelancer.existing && withinMonthlyLimit(freelancer, at));
  if (fallback) ensureCreatedBefore(fallback, at, rng);
  return fallback ?? null;
}

function splitAmount(rng: Random, total: number, parts: number): number[] {
  const unit = 10000;
  if (parts <= 1 || total < unit * parts) return [total];
  const weights = Array.from({ length: parts }, () => rng.float(0.8, 1.2));
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  const amounts = weights.slice(0, -1).map((weight) => Math.max(unit, Math.round((total * weight) / sum / unit) * unit));
  const last = total - amounts.reduce((acc, amount) => acc + amount, 0);
  if (last < unit) return [total];
  return [...amounts, last];
}

interface MilestoneTimes {
  start: Date;
  end: Date;
}

function newMilestone(contract: WorldContract, order: number, title: string, description: string, amount: number, dueDate: Date): WorldMilestone {
  return {
    id: null,
    createdAt: contract.createdAt,
    updatedAt: contract.createdAt,
    contract,
    order,
    title: title.slice(0, LIMITS.milestone.titleMax),
    description,
    amount,
    dueDate,
    status: "PENDING",
    startedAt: null,
    submission: null,
    revisions: [],
    approval: null,
    cancelledAt: null,
    payment: { status: "UNPAID", recordedAt: null, confirmedAt: null, reference: null, transaction: null },
  };
}

/** How approved milestones were paid (off-platform records), by weight. */
type PaymentMix = readonly (readonly ["CONFIRMED" | "RECORDED" | "UNPAID", number])[];

/**
 * Approves a milestone and, by the payment mix, records its off-platform
 * payment. Without `paymentRecords` the milestone stays UNPAID whatever the
 * draw (the production seed never fabricates payment records).
 */
function approveMilestone(rng: Random, milestone: WorldMilestone, window: MilestoneTimes, anchor: Date, paymentMix: PaymentMix, paymentRecords: boolean): WorldTransaction | null {
  const contract = milestone.contract;
  const span = window.end.getTime() - window.start.getTime();
  milestone.startedAt = addMs(window.start, span * rng.float(0, 0.1));
  const submittedAt = addMs(window.start, span * rng.float(0.55, 0.8));
  if (rng.chance(0.2)) {
    const firstSubmission = addMs(window.start, span * rng.float(0.3, 0.45));
    milestone.revisions.push({ note: revisionNote(rng), at: addMs(firstSubmission, span * rng.float(0.02, 0.08)) });
  }
  milestone.submission = { note: submissionNote(rng, contract.job.template.deliverableNoun), at: submittedAt };
  const approvedAt = addMs(submittedAt, Math.max(MINUTE_MS, (window.end.getTime() - submittedAt.getTime()) * rng.float(0.3, 0.95)));
  milestone.approval = { at: approvedAt, feedback: approvalFeedback(rng) };
  milestone.status = "APPROVED";
  milestone.updatedAt = approvedAt;

  const latest = daysBefore(anchor, 5 / (24 * 60));
  const choice = rng.weighted(paymentMix);
  if (choice === "UNPAID" || !paymentRecords) return null;
  const recordedAt = minDate(addMs(approvedAt, rng.float(1, 96) * HOUR_MS), latest);
  if (recordedAt.getTime() <= approvedAt.getTime()) return null;
  const reference = paymentReference(rng);
  const transaction: WorldTransaction = {
    id: null,
    createdAt: recordedAt,
    kind: "MILESTONE_OFF_PLATFORM_RECORD",
    user: contract.client,
    counterparty: contract.freelancer,
    amount: milestone.amount,
    status: "RECORDED",
    provider: "OFF_PLATFORM",
    subscription: null,
    contract,
    milestone,
    notes: reference,
    membership: null,
    capturedAt: null,
  };
  milestone.payment = { status: "RECORDED_OFF_PLATFORM", recordedAt, confirmedAt: null, reference, transaction };
  milestone.updatedAt = recordedAt;
  if (choice === "CONFIRMED") {
    const confirmedAt = minDate(addMs(recordedAt, rng.float(1, 72) * HOUR_MS), latest);
    if (confirmedAt.getTime() > recordedAt.getTime()) {
      milestone.payment.status = "CONFIRMED_OFF_PLATFORM";
      milestone.payment.confirmedAt = confirmedAt;
      milestone.updatedAt = confirmedAt;
    }
  }
  return transaction;
}

function workInProgress(rng: Random, milestone: WorldMilestone, window: MilestoneTimes, state: MilestoneStatus): void {
  const span = Math.max(0, window.end.getTime() - window.start.getTime());
  milestone.startedAt = addMs(window.start, span * rng.float(0, 0.15));
  milestone.updatedAt = milestone.startedAt;
  if (state === "IN_PROGRESS") {
    milestone.status = "IN_PROGRESS";
    return;
  }
  if (state === "PENDING") {
    milestone.startedAt = null;
    milestone.updatedAt = milestone.createdAt;
    return;
  }
  const submittedAt = addMs(window.start, span * rng.float(0.35, 0.7));
  milestone.submission = { note: submissionNote(rng, milestone.contract.job.template.deliverableNoun), at: submittedAt };
  milestone.status = "SUBMITTED";
  milestone.updatedAt = submittedAt;
  if (state === "CHANGES_REQUESTED") {
    const at = addMs(submittedAt, (window.end.getTime() - submittedAt.getTime()) * rng.float(0.3, 0.9));
    milestone.revisions.push({ note: revisionNote(rng), at });
    milestone.status = "CHANGES_REQUESTED";
    milestone.updatedAt = at;
  }
}

function segments(start: Date, end: Date, parts: number): MilestoneTimes[] {
  const span = Math.max(0, end.getTime() - start.getTime());
  return Array.from({ length: parts }, (_, index) => ({
    start: addMs(start, (span * index) / parts),
    end: addMs(start, (span * (index + 1)) / parts),
  }));
}

export interface BuiltContract {
  contract: WorldContract;
  transactions: WorldTransaction[];
}

/**
 * A contract offered on the job: the freelancer's proposal (accepted, or
 * back to shortlisted after a declined offer), the contract with its status
 * history, milestones in a matching state and off-platform payment records.
 */
export function buildContract(
  context: MarketContext,
  job: WorldJob,
  plan: ContractPlan,
  position: number,
  byCategory: Map<string, WorldFreelancer[]>,
  everyone: readonly WorldFreelancer[],
): BuiltContract | null {
  const rng = context.rng.fork(`contract:${job.index}:${position}`);
  const anchor = context.anchor;
  const latest = daysBefore(anchor, 0.25);
  const publish = job.publishedAt;
  const status = plan.status;

  let proposalAt: Date;
  let offerAt: Date;
  let acceptedAt: Date | null = null;
  let endAt: Date | null = null;
  if (status === "PENDING_ACCEPTANCE") {
    offerAt = maxDate(daysBefore(anchor, rng.float(0.2, 6)), addMs(publish, 3 * HOUR_MS));
    proposalAt = between(() => rng.next(), addMs(publish, HOUR_MS), addMs(offerAt, -HOUR_MS));
  } else if (status === "DECLINED") {
    [proposalAt, offerAt, endAt] = chain(publish, [rng.float(0.1, 4), rng.float(0.5, 5), rng.float(0.1, 3)], latest) as [Date, Date, Date];
  } else {
    const [workLow, workHigh] = WORK_DAYS[job.duration];
    const steps = [rng.float(0.1, 4), rng.float(0.5, 6), rng.float(0.05, 2)];
    const work = status === "COMPLETED" ? rng.float(workLow, workHigh) : status === "CANCELLED" ? rng.float(5, 45) : 0;
    const finishBy = status === "COMPLETED" ? daysBefore(anchor, 1.5) : latest;
    const [proposal, offer, accepted] = chain(publish, [...steps, 0], addDays(finishBy, -Math.min(work, 5))) as [Date, Date, Date];
    proposalAt = proposal;
    offerAt = offer;
    acceptedAt = accepted;
    if (status === "COMPLETED" || status === "CANCELLED") {
      const room = (finishBy.getTime() - accepted.getTime()) / DAY_MS;
      endAt = addDays(accepted, Math.max(Math.min(work, room * rng.float(0.6, 1)), Math.min(room, 3)));
    }
  }

  const freelancer = plan.freelancer ?? contractFreelancer(rng, job, byCategory, everyone, proposalAt);
  if (!freelancer) return null;
  ensureCreatedBefore(freelancer, proposalAt, rng);
  const proposal = newProposal(rng, job, freelancer, proposalAt);
  if (rng.chance(0.6)) {
    pushStatus(proposal, "SHORTLISTED", between(() => rng.next(), addMs(proposalAt, MINUTE_MS), addMs(offerAt, -MINUTE_MS)), job.client);
  }
  pushStatus(proposal, "ACCEPTED", offerAt, job.client);
  job.proposals.push(proposal);

  const [deadlineLow, deadlineHigh] = DEADLINE_DAYS[job.duration];
  const startDate = acceptedAt ?? offerAt;
  const template = job.template;
  const milestoneTitles = template.milestones.length > 0 ? [...template.milestones] : ["Delivery"];
  const isHourly = job.budgetType === "HOURLY";
  const hours = milestoneTitles.map(() => rng.int(4, 16) * 5);
  const amounts = isHourly
    ? hours.map((count) => Math.max(10000, Math.round((proposal.bidAmount * count) / 10000) * 10000))
    : splitAmount(rng, proposal.bidAmount, milestoneTitles.length);
  const titles = amounts.length === milestoneTitles.length ? milestoneTitles : [milestoneTitles.join(", ").slice(0, LIMITS.milestone.titleMax)];

  const contract: WorldContract = {
    id: null,
    createdAt: offerAt,
    updatedAt: offerAt,
    job,
    proposal,
    client: job.client,
    freelancer,
    title: job.title.slice(0, LIMITS.contract.titleMax),
    terms: contractTerms(rng, { budgetType: job.budgetType, scope: job.scope, deliverables: job.deliverables, milestoneCount: titles.length }).slice(0, LIMITS.contract.termsMax),
    type: job.budgetType,
    amount: isHourly ? proposal.bidAmount : amounts.reduce((sum, amount) => sum + amount, 0),
    startDate,
    deadline: addDays(startDate, rng.float(deadlineLow, deadlineHigh)),
    status: "PENDING_ACCEPTANCE",
    history: [{ status: "PENDING_ACCEPTANCE", at: offerAt, by: job.client, note: null }],
    acceptedAt: null,
    completedAt: null,
    declinedAt: null,
    cancellation: null,
    declineReason: null,
    milestones: [],
    reviews: [],
  };
  proposal.contract = contract;
  const deadline = contract.deadline ?? addDays(startDate, 30);
  const dueSpan = deadline.getTime() - startDate.getTime();
  contract.milestones = titles.map((title, order) =>
    newMilestone(
      contract,
      order,
      title,
      milestoneDescription(rng, job.budgetType, job.scope[order % Math.max(1, job.scope.length)] ?? title, hours[order] ?? 40),
      amounts[order] ?? amounts[0] ?? proposal.bidAmount,
      addMs(startDate, (dueSpan * (order + 1)) / titles.length),
    ),
  );

  const transactions: WorldTransaction[] = [];
  const history = (entry: StatusChange<WorldContract["status"]>) => {
    contract.history.push(entry);
    contract.status = entry.status;
    contract.updatedAt = entry.at;
  };

  if (status === "DECLINED" && endAt) {
    const reason = declineReason(rng);
    history({ status: "DECLINED", at: endAt, by: freelancer, note: reason });
    contract.declinedAt = endAt;
    contract.declineReason = reason;
    for (const milestone of contract.milestones) {
      milestone.status = "CANCELLED";
      milestone.cancelledAt = endAt;
      milestone.updatedAt = endAt;
    }
    pushStatus(proposal, "SHORTLISTED", endAt, job.client);
    proposal.contract = null;
    return { contract, transactions };
  }
  if (status === "PENDING_ACCEPTANCE" || !acceptedAt) return { contract, transactions };

  history({ status: "ACTIVE", at: acceptedAt, by: freelancer, note: null });
  contract.acceptedAt = acceptedAt;
  const milestones = contract.milestones;

  const paidMix = (mix: PaymentMix): PaymentMix => (plan.paid ? [["CONFIRMED", 1]] : mix);
  const paymentRecords = context.offPlatformPaymentRecords !== false;
  if (status === "COMPLETED" && endAt) {
    const windows = segments(acceptedAt, endAt, milestones.length);
    milestones.forEach((milestone, index) => {
      const window = windows[index] ?? { start: acceptedAt, end: endAt };
      const record = approveMilestone(rng, milestone, window, anchor, paidMix([["CONFIRMED", 75], ["RECORDED", 15], ["UNPAID", 10]]), paymentRecords);
      if (record) transactions.push(record);
    });
    const lastApproval = maxDate(endAt, ...milestones.map((milestone) => milestone.approval?.at ?? acceptedAt));
    const completedAt = minDate(addMs(lastApproval, rng.float(0.5, 30) * HOUR_MS), daysBefore(anchor, 1));
    history({ status: "COMPLETED", at: maxDate(completedAt, addMs(lastApproval, MINUTE_MS)), by: job.client, note: null });
    contract.completedAt = contract.updatedAt;
    return { contract, transactions };
  }

  const workEnd = status === "CANCELLED" && endAt ? endAt : latest;
  const mostApproved = Math.max(0, milestones.length - 1);
  const randomApproved = rng.int(0, mostApproved);
  const approvedCount = plan.approvedMilestones === undefined ? randomApproved : Math.min(plan.approvedMilestones, mostApproved);
  const windows = segments(acceptedAt, workEnd, Math.max(1, approvedCount + 1));
  milestones.forEach((milestone, index) => {
    const window = windows[Math.min(index, windows.length - 1)] ?? { start: acceptedAt, end: workEnd };
    if (index < approvedCount) {
      const record = approveMilestone(rng, milestone, window, anchor, paidMix([["CONFIRMED", 50], ["RECORDED", 25], ["UNPAID", 25]]), paymentRecords);
      if (record) transactions.push(record);
    } else if (index === approvedCount) {
      const randomState = rng.weighted<MilestoneStatus>([["IN_PROGRESS", 45], ["SUBMITTED", 30], ["CHANGES_REQUESTED", 15], ["PENDING", 10]]);
      workInProgress(rng, milestone, window, plan.openMilestone ?? randomState);
    }
  });

  if (status === "CANCELLED" && endAt) {
    const by: WorldUser = rng.chance(0.7) ? job.client : freelancer;
    const reason = cancellationReason(rng, by === job.client ? "CLIENT" : "FREELANCER");
    const cancelledAt = maxDate(endAt, ...milestones.map(lastWorkAt));
    history({ status: "CANCELLED", at: cancelledAt, by, note: null });
    contract.cancellation = { by, reason, at: cancelledAt };
    for (const milestone of milestones) {
      if (milestone.status === "APPROVED" || milestone.status === "CANCELLED") continue;
      milestone.status = "CANCELLED";
      milestone.cancelledAt = cancelledAt;
      milestone.updatedAt = cancelledAt;
    }
  }
  return { contract, transactions };
}

/** The last work event of a milestone (payments excluded). */
function lastWorkAt(milestone: WorldMilestone): Date {
  const moments = [milestone.createdAt, milestone.startedAt, milestone.submission?.at, milestone.approval?.at, ...milestone.revisions.map((revision) => revision.at)];
  return maxDate(...moments.filter((moment): moment is Date => moment instanceof Date));
}

// Reviews ----------------------------------------------------------------------------------

/** A review of a completed contract; its comment is one the batch has not used yet while combinations remain (`usage`). */
export function addReview(rng: Random, contract: WorldContract, direction: WorldReview["direction"], anchor: Date, usage: WritingUsage): WorldReview | null {
  if (!contract.completedAt) return null;
  const reviewer: WorldUser = direction === "CLIENT_TO_FREELANCER" ? contract.client : contract.freelancer;
  const reviewee: WorldUser = direction === "CLIENT_TO_FREELANCER" ? contract.freelancer : contract.client;
  const latest = daysBefore(anchor, 5 / (24 * 60));
  const earliest = addMs(contract.completedAt, 2 * HOUR_MS);
  if (earliest.getTime() >= latest.getTime()) return null;
  const at = between(() => rng.next(), earliest, minDate(addDays(contract.completedAt, 12), latest), 1.5);
  const rating = reviewRating(rng);
  const review: WorldReview = {
    id: null,
    createdAt: at,
    contract,
    reviewer,
    reviewee,
    direction,
    rating,
    comment: reviewComment(rng, direction, rating, { name: reviewee.firstName, project: contract.job.template.projectNoun }, usage),
  };
  contract.reviews.push(review);
  return review;
}

// Invitations and saved jobs ---------------------------------------------------------------

export function addInvitation(
  rng: Random,
  job: WorldJob,
  freelancer: WorldFreelancer,
  at: Date,
  anchor: Date,
  outcome: "FOR_PROPOSAL" | "OPEN",
): WorldInvitation {
  const latest = daysBefore(anchor, 5 / (24 * 60));
  const invitation: WorldInvitation = {
    id: null,
    createdAt: at,
    updatedAt: at,
    job,
    freelancer,
    message: invitationMessage(rng, freelancer.firstName),
    status: "PENDING",
    respondedAt: null,
    expiresAt: addDays(at, 14),
  };
  if (outcome === "OPEN") {
    const expired = invitation.expiresAt.getTime() <= anchor.getTime();
    const declined = rng.chance(expired ? 0.4 : 0.3);
    if (declined) {
      const respondedAt = minDate(addMs(at, rng.float(1, 72) * HOUR_MS), latest, addMs(invitation.expiresAt, -HOUR_MS));
      if (respondedAt.getTime() > at.getTime()) {
        invitation.status = "DECLINED";
        invitation.respondedAt = respondedAt;
        invitation.updatedAt = respondedAt;
      }
    } else if (expired) {
      invitation.status = "EXPIRED";
      invitation.updatedAt = invitation.expiresAt;
    }
  }
  job.invitations.push(invitation);
  return invitation;
}

export function linkInvitationToProposal(invitation: WorldInvitation, proposal: WorldProposal): void {
  invitation.status = "ACCEPTED";
  invitation.respondedAt = proposal.createdAt;
  invitation.updatedAt = proposal.createdAt;
  proposal.invitation = invitation;
}

export function addSavedJob(rng: Random, freelancer: WorldFreelancer, job: WorldJob, anchor: Date): WorldSavedJob | null {
  const from = addMs(maxDate(job.publishedAt, freelancer.createdAt), 10 * MINUTE_MS);
  const to = minDate(job.closedAt ?? anchor, daysBefore(anchor, 5 / (24 * 60)));
  if (to.getTime() <= from.getTime()) return null;
  return { id: null, user: freelancer, job, createdAt: between(() => rng.next(), from, to) };
}

