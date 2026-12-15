import { z } from "zod";
import {
  AVAILABILITY_STATUSES,
  BUDGET_TYPES,
  ENGAGEMENT_TYPES,
  EXPERIENCE_LEVELS,
  JOB_DURATIONS,
  type AvailabilityStatus,
  type BudgetType,
  type EngagementType,
  type ExperienceLevel,
  type JobDuration,
} from "@/lib/domain/enums";
import { MAX_AMOUNT_RUPEES, toMinor } from "@/lib/money";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, type PageParams } from "@/lib/pagination";
import {
  objectIdSchema,
  searchParamEnum,
  searchParamInt,
  searchParamList,
  searchParamText,
  type SearchParamsRecord,
  type SearchParamValue,
} from "@/lib/validation/common";

/**
 * Marketplace (F2) schemas and URL parameters, shared by the server pages,
 * the URL-driven filter components and the saved-jobs actions. Isomorphic: no
 * server imports.
 *
 * Search state lives in the URL so results are shareable and the back button
 * works. Budgets and rates are typed in whole rupees (`?min=500&max=2000`) and
 * converted to paise here, so services only ever see paise.
 */

// Saved jobs -----------------------------------------------------------------

/** One schema for the save/unsave buttons and the actions (the server re-checks). */
export const savedJobInputSchema = z.object({ jobId: objectIdSchema });
export type SavedJobInput = z.output<typeof savedJobInputSchema>;

// Shared ---------------------------------------------------------------------

/** Longest search text accepted from the URL. */
export const SEARCH_QUERY_MAX_LENGTH = 120;
/** Most skills a search can filter on at once. */
export const SEARCH_SKILLS_MAX = 10;

type ParamSource = SearchParamsRecord | URLSearchParams;

/** Reads a parameter from a page's `searchParams` record or from URLSearchParams (repeated keys become a list). */
function read(source: ParamSource, key: string): SearchParamValue {
  if (source instanceof URLSearchParams) {
    const values = source.getAll(key);
    if (values.length === 0) return undefined;
    return values.length === 1 ? values[0] : values;
  }
  return source[key];
}

function enumList<T extends string>(source: ParamSource, key: string, allowed: readonly T[]): T[] {
  return searchParamList(read(source, key), allowed.length).filter((value): value is T =>
    (allowed as readonly string[]).includes(value),
  );
}

function slugList(source: ParamSource, key: string, max: number): string[] {
  return searchParamList(read(source, key), max)
    .map((value) => value.toLowerCase())
    .filter((value) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 100);
}

function slugParam(source: ParamSource, key: string): string | undefined {
  const value = searchParamText(read(source, key), 100)?.toLowerCase();
  return value && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) ? value : undefined;
}

/** A whole-rupee amount from the URL; 0, negatives and malformed values count as unset. */
function rupeeParam(source: ParamSource, key: string): number | undefined {
  return searchParamInt(read(source, key), { min: 1, max: MAX_AMOUNT_RUPEES });
}

/** A rupee range from the URL as paise; a reversed range is swapped. */
function rupeeRange(source: ParamSource, minKey: string, maxKey: string): { min?: number; max?: number } {
  let min = rupeeParam(source, minKey);
  let max = rupeeParam(source, maxKey);
  if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min];
  return {
    ...(min !== undefined ? { min: toMinor(min) } : {}),
    ...(max !== undefined ? { max: toMinor(max) } : {}),
  };
}

/** `?page=&pageSize=` with the marketplace's bounds (page ≥ 1, at most 50 per page). */
function pageParams(source: ParamSource, defaultSize = DEFAULT_PAGE_SIZE): PageParams {
  const page = searchParamInt(read(source, "page"), { min: 1, max: 10_000 }) ?? 1;
  const pageSize = Math.min(searchParamInt(read(source, "pageSize"), { min: 1 }) ?? defaultSize, MAX_PAGE_SIZE);
  return { page, pageSize };
}

// Jobs -----------------------------------------------------------------------

export const JOB_SORTS = ["relevance", "newest", "budget_high", "budget_low", "fewest_proposals"] as const;
export type JobSort = (typeof JOB_SORTS)[number];
export const JOB_SORT_LABELS: Record<JobSort, string> = {
  relevance: "Best match for your search",
  newest: "Newest",
  budget_high: "Highest budget",
  budget_low: "Lowest budget",
  fewest_proposals: "Fewest proposals",
};

export const POSTED_WITHIN = ["1d", "3d", "7d", "30d"] as const;
export type PostedWithin = (typeof POSTED_WITHIN)[number];
export const POSTED_WITHIN_LABELS: Record<PostedWithin, string> = {
  "1d": "Last 24 hours",
  "3d": "Last 3 days",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
};
export const POSTED_WITHIN_DAYS: Record<PostedWithin, number> = { "1d": 1, "3d": 3, "7d": 7, "30d": 30 };

/** URL parameter names of the job search (also used by the filter components). */
export const JOB_SEARCH_PARAMS = {
  q: "q",
  category: "category",
  skills: "skills",
  budgetType: "type",
  budgetMin: "min",
  budgetMax: "max",
  experience: "experience",
  duration: "duration",
  engagement: "engagement",
  postedWithin: "posted",
  sort: "sort",
} as const;

export interface JobSearchFilters {
  q?: string;
  /** Category slug. */
  category?: string;
  /** Skill slugs; a job matches when it has any of them. */
  skills: string[];
  budgetType?: BudgetType;
  /** Paise; jobs whose budget range overlaps [budgetMin, budgetMax] match. */
  budgetMin?: number;
  budgetMax?: number;
  experience: ExperienceLevel[];
  duration: JobDuration[];
  engagement: EngagementType[];
  postedWithin?: PostedWithin;
}

export interface JobSearchQuery extends JobSearchFilters, PageParams {
  sort: JobSort;
}

/** The default sort: relevance while searching, otherwise newest first. */
export function defaultJobSort(q: string | undefined): JobSort {
  return q ? "relevance" : "newest";
}

/** Parses the job search URL (unknown or malformed values are ignored, never rejected). */
export function parseJobSearchParams(source: ParamSource): JobSearchQuery {
  const P = JOB_SEARCH_PARAMS;
  const q = searchParamText(read(source, P.q), SEARCH_QUERY_MAX_LENGTH);
  const range = rupeeRange(source, P.budgetMin, P.budgetMax);
  const requestedSort = searchParamEnum(read(source, P.sort), JOB_SORTS);
  const sort = requestedSort === "relevance" && !q ? "newest" : (requestedSort ?? defaultJobSort(q));
  const category = slugParam(source, P.category);
  const budgetType = searchParamEnum(read(source, P.budgetType), BUDGET_TYPES);
  const postedWithin = searchParamEnum(read(source, P.postedWithin), POSTED_WITHIN);
  return {
    ...(q ? { q } : {}),
    ...(category ? { category } : {}),
    skills: slugList(source, P.skills, SEARCH_SKILLS_MAX),
    ...(budgetType ? { budgetType } : {}),
    ...(range.min !== undefined ? { budgetMin: range.min } : {}),
    ...(range.max !== undefined ? { budgetMax: range.max } : {}),
    experience: enumList(source, P.experience, EXPERIENCE_LEVELS),
    duration: enumList(source, P.duration, JOB_DURATIONS),
    engagement: enumList(source, P.engagement, ENGAGEMENT_TYPES),
    ...(postedWithin ? { postedWithin } : {}),
    sort,
    ...pageParams(source),
  };
}

/** How many job filters are set (search text and sort excluded), for the mobile "Filters" button. */
export function countJobFilters(filters: JobSearchFilters): number {
  return [
    filters.category,
    filters.skills.length > 0,
    filters.budgetType,
    filters.budgetMin !== undefined || filters.budgetMax !== undefined,
    filters.experience.length > 0,
    filters.duration.length > 0,
    filters.engagement.length > 0,
    filters.postedWithin,
  ].filter(Boolean).length;
}

/** Whether any filter or search text narrows the results. */
export function hasJobFilters(filters: JobSearchFilters): boolean {
  return Boolean(filters.q) || countJobFilters(filters) > 0;
}

// Freelancers ----------------------------------------------------------------

export const FREELANCER_SORTS = ["best_match", "rating", "rate_low", "rate_high", "newest"] as const;
export type FreelancerSort = (typeof FREELANCER_SORTS)[number];
export const FREELANCER_SORT_LABELS: Record<FreelancerSort, string> = {
  best_match: "Best match",
  rating: "Highest rated",
  rate_low: "Lowest rate",
  rate_high: "Highest rate",
  newest: "Newest profiles",
};

export const FREELANCER_SEARCH_PARAMS = {
  q: "q",
  category: "category",
  skills: "skills",
  experience: "experience",
  rateMin: "min",
  rateMax: "max",
  availability: "availability",
  country: "country",
  sort: "sort",
} as const;

export const COUNTRY_MAX_LENGTH = 80;

export interface FreelancerSearchFilters {
  q?: string;
  /** Category slug (the freelancer's primary category). */
  category?: string;
  /** Skill slugs; a profile matches when it has any of them. */
  skills: string[];
  experience: ExperienceLevel[];
  /** Hourly rate bounds in paise. */
  rateMin?: number;
  rateMax?: number;
  availability: AvailabilityStatus[];
  country?: string;
}

export interface FreelancerSearchQuery extends FreelancerSearchFilters, PageParams {
  sort: FreelancerSort;
}

/** Parses the freelancer directory URL (unknown or malformed values are ignored). */
export function parseFreelancerSearchParams(source: ParamSource): FreelancerSearchQuery {
  const P = FREELANCER_SEARCH_PARAMS;
  const q = searchParamText(read(source, P.q), SEARCH_QUERY_MAX_LENGTH);
  const range = rupeeRange(source, P.rateMin, P.rateMax);
  const category = slugParam(source, P.category);
  const country = searchParamText(read(source, P.country), COUNTRY_MAX_LENGTH);
  return {
    ...(q ? { q } : {}),
    ...(category ? { category } : {}),
    skills: slugList(source, P.skills, SEARCH_SKILLS_MAX),
    experience: enumList(source, P.experience, EXPERIENCE_LEVELS),
    ...(range.min !== undefined ? { rateMin: range.min } : {}),
    ...(range.max !== undefined ? { rateMax: range.max } : {}),
    availability: enumList(source, P.availability, AVAILABILITY_STATUSES),
    ...(country ? { country } : {}),
    sort: searchParamEnum(read(source, P.sort), FREELANCER_SORTS) ?? "best_match",
    ...pageParams(source),
  };
}

/** How many freelancer filters are set (search text and sort excluded). */
export function countFreelancerFilters(filters: FreelancerSearchFilters): number {
  return [
    filters.category,
    filters.skills.length > 0,
    filters.experience.length > 0,
    filters.rateMin !== undefined || filters.rateMax !== undefined,
    filters.availability.length > 0,
    filters.country,
  ].filter(Boolean).length;
}

export function hasFreelancerFilters(filters: FreelancerSearchFilters): boolean {
  return Boolean(filters.q) || countFreelancerFilters(filters) > 0;
}

// Find work (/dashboard/jobs) --------------------------------------------------

export const FIND_WORK_TABS = ["best", "recent"] as const;
export type FindWorkTab = (typeof FIND_WORK_TABS)[number];
export const FIND_WORK_TAB_LABELS: Record<FindWorkTab, string> = { best: "Best matches", recent: "Most recent" };

export function parseFindWorkTab(source: ParamSource): FindWorkTab {
  return searchParamEnum(read(source, "tab"), FIND_WORK_TABS) ?? "best";
}
