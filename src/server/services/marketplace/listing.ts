import "server-only";
import type { PipelineStage, QueryFilter, Types } from "mongoose";
import type {
  BudgetType,
  Currency,
  EngagementType,
  ExperienceLevel,
  JobDuration,
  JobStatus,
} from "@/lib/domain/enums";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, pageSkip, paginated, type PageParams, type Paginated } from "@/lib/pagination";
import { POSTED_WITHIN_DAYS, type JobSearchFilters, type JobSort } from "@/lib/validation/marketplace";
import { connectDB } from "@/server/db/connect";
import { toId, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { ClientProfileModel } from "@/server/models/client-profile";
import { JobModel, type JobAttrs } from "@/server/models/job";
import { activeMembershipQuery } from "@/server/billing/entitlements";
import { SubscriptionModel } from "@/server/models/subscription";
import { UserModel } from "@/server/models/user";
import { demoFilter } from "@/server/services/settings/demo";
import { getCategoryById, getCategoryBySlug, getSkillsByIds, listCategories, listSkills } from "@/server/services/taxonomy";
import { clientDisplayName, EXCERPT_SOURCE_LENGTH, excerptOf, textOrNull } from "./mappers";
import type { JobCardDTO, TaxonomyRefDTO } from "./types";

/**
 * Job listing building blocks shared by search, recommendations, related
 * jobs and saved jobs (docs/ARCHITECTURE.md §8, §17, §22).
 *
 * Every listing reads only the card fields (the description is cut to the
 * excerpt inside MongoDB), sorts genuine records before samples
 * (`genuineFirst`), then on indexed fields with an `_id` tie-breaker, and
 * loads client details, categories and skills for a whole page at once.
 */

export type JobFilter = QueryFilter<JobAttrs>;

/**
 * The freelancer listing rule (§18), in one place: a real freelancer's
 * profile is listed (directory and its search, category and country filters,
 * featured freelancers, a client's invite search) only while their membership
 * gives access (`activeMembershipQuery`); demo freelancers have DEMO access
 * and follow demo mode instead. Their profile page still opens by direct
 * link. Pipeline stages for `freelancerProfiles` (reads `user` and `isDemo`).
 */
export function listedMemberStages(now: Date = new Date()): PipelineStage[] {
  return [
    {
      $lookup: {
        from: SubscriptionModel.collection.collectionName,
        localField: "user",
        foreignField: "user",
        as: "listingMembership",
        pipeline: [{ $match: activeMembershipQuery(now) }, { $limit: 1 }, { $project: { _id: 1 } }],
      },
    },
    { $match: { $or: [{ isDemo: true }, { "listingMembership.0": { $exists: true } }] } },
    { $unset: "listingMembership" },
  ];
}

/** §8 public listing rules without the demo rule: OPEN, PUBLIC, not removed by moderation, not deleted. */
export function publicJobBaseFilter(): JobFilter {
  return { status: "OPEN", visibility: "PUBLIC", "moderation.status": { $ne: "REMOVED" }, deletedAt: null };
}

/** §8 public listing rules plus the demo visibility rule (§17). */
export function publicJobFilter(demoMode: boolean): JobFilter {
  return { ...publicJobBaseFilter(), ...demoFilter(demoMode) };
}

/** Highest page number a listing serves (deeper pages are not useful to browse). */
export const MAX_PAGE = 10_000;
/** Most cards a non-paginated listing returns (home, explore and dashboard widgets). */
export const MAX_LIST_LIMIT = MAX_PAGE_SIZE;

/** Page parameters clamped to the contract: page 1..10,000, page size 1..50. */
export function boundedPageParams(params: PageParams): PageParams {
  const page = Number.isInteger(params.page) && params.page > 0 ? Math.min(params.page, MAX_PAGE) : 1;
  const pageSize =
    Number.isInteger(params.pageSize) && params.pageSize > 0 ? Math.min(params.pageSize, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE;
  return { page, pageSize };
}

/** A list limit clamped to 0..50 (0 for anything that is not a positive number). */
export function boundedLimit(limit: number): number {
  return Number.isFinite(limit) && limit > 0 ? Math.min(Math.trunc(limit), MAX_LIST_LIMIT) : 0;
}

/** A job as the listing queries return it (card fields only). */
export interface RawJobCard {
  _id: Types.ObjectId;
  slug: string;
  title: string;
  excerptSource: string;
  budgetType: BudgetType;
  budgetMin: number;
  budgetMax: number;
  currency: Currency;
  experienceLevel: ExperienceLevel;
  duration: JobDuration;
  engagement: EngagementType;
  status: JobStatus;
  category: Types.ObjectId;
  skills: Types.ObjectId[];
  proposalCount: number;
  publishedAt: Date | null;
  isDemo: boolean;
  client: Types.ObjectId;
}

/** `$project` of the card fields; the description is cut to what the excerpt needs. */
export const JOB_CARD_PROJECTION = {
  _id: 1,
  slug: 1,
  title: 1,
  excerptSource: { $substrCP: ["$description", 0, EXCERPT_SOURCE_LENGTH] },
  budgetType: 1,
  budgetMin: 1,
  budgetMax: 1,
  currency: 1,
  experienceLevel: 1,
  duration: 1,
  engagement: 1,
  status: 1,
  category: 1,
  skills: 1,
  proposalCount: 1,
  publishedAt: 1,
  isDemo: 1,
  client: 1,
} as const;

/**
 * Genuine records before samples (§17), then `sort`. A data-realm rule, not a
 * paid boost (§18 has no search boost): with demo mode on, a sample never
 * outranks a genuine job or freelancer that matches the same listing.
 * MongoDB sorts a false or missing `isDemo` before `true`. `sort` keeps its
 * own order, including a text score, and still ends with `_id`.
 */
export function genuineFirst(sort: Record<string, 1 | -1>): Record<string, 1 | -1> {
  return { isDemo: 1, ...sort };
}

/** Sort orders of the job search; each ends with `_id` so pages never overlap. */
export const JOB_SORT_SPECS: Record<JobSort, Record<string, 1 | -1>> = {
  relevance: { score: -1, publishedAt: -1, _id: -1 },
  newest: { publishedAt: -1, _id: -1 },
  budget_high: { budgetMax: -1, publishedAt: -1, _id: -1 },
  budget_low: { budgetMin: 1, publishedAt: -1, _id: -1 },
  fewest_proposals: { proposalCount: 1, publishedAt: -1, _id: -1 },
};

export interface ResolvedTaxonomyFilters {
  categoryId: Types.ObjectId | null;
  skillIds: Types.ObjectId[];
  /**
   * A category or skill filter was requested but none of its slugs exist, so
   * nothing can match (the page shows the empty state with "Clear filters").
   */
  unmatched: boolean;
}

/** Category and skill slugs from the URL as ids (unknown skill slugs are dropped). */
export async function resolveTaxonomyFilters(
  categorySlug: string | undefined,
  skillSlugs: readonly string[],
): Promise<ResolvedTaxonomyFilters> {
  const [category, skills] = await Promise.all([
    categorySlug ? getCategoryBySlug(categorySlug, { includeInactive: true }) : Promise.resolve(null),
    skillSlugs.length > 0 ? listSkills({ includeInactive: true }) : Promise.resolve([]),
  ]);
  const wanted = new Set(skillSlugs);
  const skillIds = skills.filter((skill) => wanted.has(skill.slug)).map((skill) => toObjectId(skill.id));
  return {
    categoryId: category ? toObjectId(category.id) : null,
    skillIds,
    unmatched: (Boolean(categorySlug) && !category) || (skillSlugs.length > 0 && skillIds.length === 0),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The user's search filters as a MongoDB filter (combine with a listing rule). */
export function jobSearchFilter(filters: JobSearchFilters, taxonomy: ResolvedTaxonomyFilters, now: Date = new Date()): JobFilter {
  const filter: JobFilter = {};
  if (filters.q) filter.$text = { $search: filters.q };
  if (taxonomy.categoryId) filter.category = taxonomy.categoryId;
  if (taxonomy.skillIds.length > 0) filter.skills = { $in: taxonomy.skillIds };
  if (filters.budgetType) filter.budgetType = filters.budgetType;
  // Overlap of the job's [budgetMin, budgetMax] with the requested range.
  if (filters.budgetMin !== undefined) filter.budgetMax = { $gte: filters.budgetMin };
  if (filters.budgetMax !== undefined) filter.budgetMin = { $lte: filters.budgetMax };
  if (filters.experience.length > 0) filter.experienceLevel = { $in: filters.experience };
  if (filters.duration.length > 0) filter.duration = { $in: filters.duration };
  if (filters.engagement.length > 0) filter.engagement = { $in: filters.engagement };
  if (filters.postedWithin) {
    filter.publishedAt = { $gte: new Date(now.getTime() - POSTED_WITHIN_DAYS[filters.postedWithin] * DAY_MS) };
  }
  return filter;
}

/**
 * One page of job cards for `filter`, genuine jobs first and then sorted by
 * `sort` (a text search adds its relevance score as `score`). `extraStages`
 * run after the match and before the sort (recommendation scores).
 */
export async function queryJobCardPage(options: {
  filter: JobFilter;
  sort: Record<string, 1 | -1>;
  params: PageParams;
  textScore?: boolean;
  extraStages?: PipelineStage[];
}): Promise<Paginated<JobCardDTO>> {
  await connectDB();
  const { filter, sort, textScore = false, extraStages = [] } = options;
  const params = boundedPageParams(options.params);
  const pipeline: PipelineStage[] = [
    { $match: filter },
    ...(textScore ? [{ $addFields: { score: { $meta: "textScore" } } } satisfies PipelineStage] : []),
    ...extraStages,
    { $sort: genuineFirst(sort) },
    { $skip: pageSkip(params) },
    { $limit: params.pageSize },
    { $project: JOB_CARD_PROJECTION },
  ];
  const [total, raw] = await Promise.all([JobModel.countDocuments(filter), JobModel.aggregate<RawJobCard>(pipeline)]);
  return paginated(await toJobCards(raw), total, params);
}

/** Up to `limit` job cards for `filter`, genuine jobs first and then sorted by `sort` (no count). */
export async function queryJobCards(options: {
  filter: JobFilter;
  sort: Record<string, 1 | -1>;
  limit: number;
  extraStages?: PipelineStage[];
}): Promise<JobCardDTO[]> {
  const limit = boundedLimit(options.limit);
  if (limit === 0) return [];
  await connectDB();
  const pipeline: PipelineStage[] = [
    { $match: options.filter },
    ...(options.extraStages ?? []),
    { $sort: genuineFirst(options.sort) },
    { $limit: limit },
    { $project: JOB_CARD_PROJECTION },
  ];
  return toJobCards(await JobModel.aggregate<RawJobCard>(pipeline));
}

/**
 * Adds `matchScore` to each job: two points per shared skill plus one for the
 * same category. Used to rank recommendations and related jobs.
 */
export function matchScoreStage(skillIds: readonly Types.ObjectId[], categoryId: Types.ObjectId | null): PipelineStage.AddFields {
  const skillPoints = skillIds.length > 0 ? { $multiply: [{ $size: { $setIntersection: ["$skills", [...skillIds]] } }, 2] } : 0;
  const categoryPoint = categoryId ? { $cond: [{ $eq: ["$category", categoryId] }, 1, 0] } : 0;
  return { $addFields: { matchScore: { $add: [skillPoints, categoryPoint] } } };
}

/** Sort for `matchScoreStage` results: best match first, then newest. */
export const MATCH_SCORE_SORT: Record<string, 1 | -1> = { matchScore: -1, publishedAt: -1, _id: -1 };

function uniqueIds(ids: readonly Types.ObjectId[]): Types.ObjectId[] {
  const seen = new Map<string, Types.ObjectId>();
  for (const id of ids) seen.set(id.toHexString(), id);
  return [...seen.values()];
}

const UNKNOWN_CATEGORY: TaxonomyRefDTO = { id: "", name: "Other", slug: "" };

export interface TaxonomyLookup {
  category: (id: string | null | undefined) => TaxonomyRefDTO | null;
  skills: (ids: readonly string[]) => TaxonomyRefDTO[];
}

/**
 * Taxonomy references for display, from the cached taxonomy (inactive
 * entries included, because existing jobs and profiles still show them).
 */
export async function taxonomyLookup(categoryIds: readonly string[], skillIds: readonly string[]): Promise<TaxonomyLookup> {
  const [categories, skills] = await Promise.all([listCategories({ includeInactive: true }), getSkillsByIds(skillIds)]);
  const categoryById = new Map<string, TaxonomyRefDTO>(
    categories.map((category) => [category.id, { id: category.id, name: category.name, slug: category.slug }]),
  );
  // Categories created after the cache was filled are read directly.
  const missing = [...new Set(categoryIds)].filter((id) => !categoryById.has(id));
  const loaded = await Promise.all(missing.map((id) => getCategoryById(id)));
  for (const category of loaded) {
    if (category) categoryById.set(category.id, { id: category.id, name: category.name, slug: category.slug });
  }
  const skillById = new Map(skills.map((skill) => [skill.id, { id: skill.id, name: skill.name, slug: skill.slug }]));
  return {
    category: (id) => (id ? (categoryById.get(id) ?? null) : null),
    skills: (ids) => ids.flatMap((id) => {
      const skill = skillById.get(id);
      return skill ? [skill] : [];
    }),
  };
}

/**
 * Maps listing rows to `JobCardDTO`s, loading the clients' names and
 * profiles for the whole page in two queries (no per-card lookups).
 */
export async function toJobCards(raw: readonly RawJobCard[]): Promise<JobCardDTO[]> {
  if (raw.length === 0) return [];
  const clientIds = uniqueIds(raw.map((job) => job.client));
  const [users, profiles, taxonomy] = await Promise.all([
    UserModel.find({ _id: { $in: clientIds } }).select({ fullName: 1 }).lean(),
    ClientProfileModel.find({ user: { $in: clientIds } })
      .select({ user: 1, companyName: 1, location: 1, ratingAvg: 1, ratingCount: 1 })
      .lean(),
    taxonomyLookup(
      raw.map((job) => toId(job.category)),
      raw.flatMap((job) => job.skills.map((skill) => toId(skill))),
    ),
  ]);
  const userById = new Map(users.map((user) => [user._id.toHexString(), user]));
  const profileByUser = new Map(profiles.map((profile) => [profile.user.toHexString(), profile]));

  return raw.map((job) => {
    const clientId = job.client.toHexString();
    const user = userById.get(clientId);
    const profile = profileByUser.get(clientId);
    return {
      id: job._id.toHexString(),
      slug: job.slug,
      title: job.title,
      excerpt: excerptOf(job.excerptSource ?? ""),
      budgetType: job.budgetType,
      budgetMin: job.budgetMin,
      budgetMax: job.budgetMax,
      currency: "INR",
      experienceLevel: job.experienceLevel,
      duration: job.duration,
      engagement: job.engagement,
      status: job.status,
      category: taxonomy.category(toId(job.category)) ?? UNKNOWN_CATEGORY,
      skills: taxonomy.skills(job.skills.map((skill) => toId(skill))),
      proposalCount: job.proposalCount ?? 0,
      publishedAt: toIsoOrNull(job.publishedAt),
      isDemo: job.isDemo === true,
      client: {
        id: clientId,
        displayName: clientDisplayName(profile?.companyName, user?.fullName ?? "FORGE client"),
        country: textOrNull(profile?.location?.country),
        ratingAvg: profile?.ratingAvg ?? 0,
        ratingCount: profile?.ratingCount ?? 0,
        isPro: false,
      },
    };
  });
}
