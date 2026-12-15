import "server-only";
import type { PipelineStage, QueryFilter, Types } from "mongoose";
import type { AvailabilityStatus } from "@/lib/domain/enums";
import { pageSkip, paginated, type Paginated } from "@/lib/pagination";
import type { FreelancerSearchFilters, FreelancerSearchQuery, FreelancerSort } from "@/lib/validation/marketplace";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toId } from "@/server/db/dto";
import { FreelancerProfileModel, type FreelancerProfileAttrs } from "@/server/models/freelancer-profile";
import { UserModel } from "@/server/models/user";
import { demoFilter, getDemoVisibility } from "@/server/services/settings/demo";
import {
  boundedLimit,
  boundedPageParams,
  genuineFirst,
  listedMemberStages,
  resolveTaxonomyFilters,
  taxonomyLookup,
  type ResolvedTaxonomyFilters,
} from "./listing";
import { RATING_CONFIDENCE, safeImageUrl, textOrNull } from "./mappers";
import type { FreelancerCardDTO } from "./types";

/**
 * Freelancer directory and featured freelancers (docs/ARCHITECTURE.md §8,
 * §17, §18, §22). Only PUBLIC profiles of active, non-deleted FREELANCER
 * accounts with a headline and an hourly rate are listed, with demo
 * visibility applied, and real freelancers only while their membership gives
 * access (`listedMemberStages`). Genuine freelancers rank before samples
 * (`genuineFirst`, a §17 realm rule); after that, ranking uses ratings and
 * profile completeness only: there is no paid boost.
 */

/** Skills shown on a freelancer card (§22: at most 6). */
export const FREELANCER_CARD_SKILLS = 6;
/** Most countries offered in the directory's country filter. */
const COUNTRY_OPTIONS_LIMIT = 200;

type ProfileFilter = QueryFilter<FreelancerProfileAttrs>;

/** Directory rules on the profile itself (account checks are part of the pipeline). */
export function directoryProfileFilter(demoMode: boolean): ProfileFilter {
  return { visibility: "PUBLIC", headline: { $gt: "" }, hourlyRate: { $gt: 0 }, ...demoFilter(demoMode) };
}

/** Joins the account and drops profiles whose account is not an active, non-deleted freelancer with a username. */
function accountStages(): PipelineStage[] {
  return [
    {
      $lookup: {
        from: UserModel.collection.collectionName,
        localField: "user",
        foreignField: "_id",
        as: "account",
        pipeline: [
          { $match: { role: "FREELANCER", status: "ACTIVE", deletedAt: null, username: { $type: "string" } } },
          { $project: { fullName: 1, username: 1, avatar: 1, profileCompletion: 1, createdAt: 1 } },
        ],
      },
    },
    { $unwind: "$account" },
  ];
}

/** Account checks, then the membership rule (§18): the stages every directory query runs after its profile match. */
export function listingStages(): PipelineStage[] {
  return [...accountStages(), ...listedMemberStages()];
}

/** The rating pulled towards zero while there are few reviews (same formula as `weightedRating`). */
const WEIGHTED_RATING_EXPRESSION = {
  $cond: [
    { $gt: ["$ratingCount", 0] },
    { $divide: [{ $multiply: ["$ratingAvg", "$ratingCount"] }, { $add: ["$ratingCount", RATING_CONFIDENCE] }] },
    0,
  ],
};

/** Sort orders of the directory (applied after `genuineFirst`); each ends with `_id` so pages never overlap. */
export const FREELANCER_SORT_SPECS: Record<FreelancerSort, Record<string, 1 | -1>> = {
  best_match: { weightedRating: -1, "account.profileCompletion": -1, jobsCompleted: -1, _id: 1 },
  rating: { ratingAvg: -1, ratingCount: -1, _id: 1 },
  rate_low: { hourlyRate: 1, _id: 1 },
  rate_high: { hourlyRate: -1, _id: 1 },
  newest: { "account.createdAt": -1, _id: -1 },
};

const CARD_PROJECTION = {
  _id: 0,
  userId: "$user",
  headline: 1,
  hourlyRate: 1,
  ratingAvg: 1,
  ratingCount: 1,
  jobsCompleted: 1,
  availability: 1,
  isDemo: 1,
  country: "$location.country",
  skills: { $slice: ["$skills", FREELANCER_CARD_SKILLS] },
  fullName: "$account.fullName",
  username: "$account.username",
  avatar: "$account.avatar",
} as const;

interface RawFreelancerCard {
  userId: Types.ObjectId;
  headline: string;
  hourlyRate: number;
  ratingAvg: number;
  ratingCount: number;
  jobsCompleted: number;
  availability: AvailabilityStatus;
  isDemo: boolean;
  country?: string | null;
  skills: Types.ObjectId[];
  fullName: string;
  username: string;
  avatar?: string | null;
}

async function toFreelancerCards(raw: readonly RawFreelancerCard[]): Promise<FreelancerCardDTO[]> {
  if (raw.length === 0) return [];
  const taxonomy = await taxonomyLookup(
    [],
    raw.flatMap((card) => card.skills.map((skill) => toId(skill))),
  );
  return raw.map((card) => ({
    id: card.userId.toHexString(),
    username: card.username,
    fullName: card.fullName,
    avatarUrl: safeImageUrl(card.avatar),
    headline: card.headline,
    hourlyRate: card.hourlyRate,
    currency: "INR",
    ratingAvg: card.ratingAvg ?? 0,
    ratingCount: card.ratingCount ?? 0,
    jobsCompleted: card.jobsCompleted ?? 0,
    skills: taxonomy.skills(card.skills.map((skill) => toId(skill))).slice(0, FREELANCER_CARD_SKILLS),
    country: textOrNull(card.country),
    availability: card.availability,
    isPro: false,
    isDemo: card.isDemo === true,
  }));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The user's directory filters on top of the directory rules. */
export function freelancerSearchFilter(
  filters: FreelancerSearchFilters,
  taxonomy: ResolvedTaxonomyFilters,
  demoMode: boolean,
): ProfileFilter {
  const filter: ProfileFilter = directoryProfileFilter(demoMode);
  if (filters.q) filter.$text = { $search: filters.q };
  if (taxonomy.categoryId) filter.primaryCategory = taxonomy.categoryId;
  if (taxonomy.skillIds.length > 0) filter.skills = { $in: taxonomy.skillIds };
  if (filters.experience.length > 0) filter.experienceLevel = { $in: filters.experience };
  if (filters.availability.length > 0) filter.availability = { $in: filters.availability };
  filter.hourlyRate = {
    $gt: 0,
    ...(filters.rateMin !== undefined ? { $gte: filters.rateMin } : {}),
    ...(filters.rateMax !== undefined ? { $lte: filters.rateMax } : {}),
  };
  if (filters.country) filter["location.country"] = { $regex: `^${escapeRegExp(filters.country)}$`, $options: "i" };
  return filter;
}

/**
 * Member freelancer directory (§24 `/freelancers`): text search on headline
 * and bio, filters, sorting and offset pagination (page size at most 50).
 * Every order puts genuine freelancers first (§17); "Best match" then orders
 * by text relevance (with a query), the confidence-weighted rating and
 * profile completeness.
 */
export async function searchFreelancers(_viewer: Viewer | null, query: FreelancerSearchQuery): Promise<Paginated<FreelancerCardDTO>> {
  const params = boundedPageParams(query);
  const [{ demoMode }, taxonomy] = await Promise.all([
    getDemoVisibility(),
    resolveTaxonomyFilters(query.category, query.skills),
  ]);
  if (taxonomy.unmatched) return paginated([], 0, params);
  const q = query.q?.trim() || undefined;
  const filter = freelancerSearchFilter({ ...query, q }, taxonomy, demoMode);
  const sort = genuineFirst(
    q && query.sort === "best_match" ? { score: -1 as const, ...FREELANCER_SORT_SPECS.best_match } : FREELANCER_SORT_SPECS[query.sort],
  );

  await connectDB();
  const [result] = await FreelancerProfileModel.aggregate<{ items: RawFreelancerCard[]; total: { count: number }[] }>([
    { $match: filter },
    ...(q ? [{ $addFields: { score: { $meta: "textScore" } } } satisfies PipelineStage] : []),
    ...listingStages(),
    { $addFields: { weightedRating: WEIGHTED_RATING_EXPRESSION } },
    { $sort: sort },
    {
      $facet: {
        items: [{ $skip: pageSkip(params) }, { $limit: params.pageSize }, { $project: CARD_PROJECTION }],
        total: [{ $count: "count" }],
      },
    },
  ]);
  const total = result?.total[0]?.count ?? 0;
  return paginated(await toFreelancerCards(result?.items ?? []), total, params);
}

/**
 * Highest-rated listed freelancers (§22, for explore and dashboards):
 * genuine freelancers first (§17), then the confidence-weighted rating,
 * review count and profile completeness. Never a paid boost (§18).
 */
export async function listFeaturedFreelancers(limit: number): Promise<FreelancerCardDTO[]> {
  const size = boundedLimit(limit);
  if (size === 0) return [];
  const { demoMode } = await getDemoVisibility();
  await connectDB();
  const raw = await FreelancerProfileModel.aggregate<RawFreelancerCard>([
    { $match: directoryProfileFilter(demoMode) },
    ...listingStages(),
    { $addFields: { weightedRating: WEIGHTED_RATING_EXPRESSION } },
    { $sort: genuineFirst({ weightedRating: -1, ratingCount: -1, "account.profileCompletion": -1, _id: 1 }) },
    { $limit: size },
    { $project: CARD_PROJECTION },
  ]);
  return toFreelancerCards(raw);
}

/**
 * Countries of listed freelancers (the same listing rules as the directory),
 * for the directory's country filter.
 * Spellings that differ only in case are merged (the capitalised one is
 * kept, since code-point order puts upper case first).
 */
export async function listFreelancerCountries(): Promise<string[]> {
  const { demoMode } = await getDemoVisibility();
  await connectDB();
  const groups = await FreelancerProfileModel.aggregate<{ _id: unknown }>([
    { $match: { ...directoryProfileFilter(demoMode), "location.country": { $type: "string", $gt: "" } } },
    ...listingStages(),
    { $group: { _id: "$location.country" } },
  ]);
  const spellings = groups
    .flatMap((group) => (typeof group._id === "string" && group._id.trim() ? [group._id.trim()] : []))
    .sort();
  const seen = new Map<string, string>();
  for (const country of spellings) {
    if (!seen.has(country.toLowerCase())) seen.set(country.toLowerCase(), country);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "en")).slice(0, COUNTRY_OPTIONS_LIMIT);
}
