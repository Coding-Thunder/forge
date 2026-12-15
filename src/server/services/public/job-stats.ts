import "server-only";
import type { Types } from "mongoose";
import { invalidateCache, memoizeWithTtl } from "@/server/cache";
import { connectDB } from "@/server/db/connect";
import { JobModel } from "@/server/models/job";
import { publicJobFilter } from "@/server/services/marketplace/listing";
import { getDemoVisibility } from "@/server/services/settings/demo";
import { getSkillsByIds } from "@/server/services/taxonomy";
import type { TrendingSkillDTO } from "./types";

/**
 * Aggregations over the publicly listed jobs (the §8 listing rule from F2's
 * `publicJobFilter`): open jobs per category and trending skills.
 *
 * Both are cached for 60 seconds per server instance under "public:*", keyed
 * by data scope: "real" counts only real jobs (what the marketing pages may
 * show, §17), "with-demo" also counts demo jobs (what members see in the
 * listings while demo mode is on). Cached values are shared and frozen.
 * Trending skills rank genuine demand first, like the listings
 * (`genuineFirst`): a §17 realm rule, not a paid boost.
 */

export const PUBLIC_STATS_TTL_MS = 60_000;
/** Trending skills look at jobs published in the last 30 days. */
export const TRENDING_WINDOW_DAYS = 30;
/** Most skills the trending ranking keeps (pages show far fewer). */
const TRENDING_MAX = 100;

const DAY_MS = 24 * 60 * 60 * 1000;

type DataScope = "real" | "with-demo";

function scopeOf(includeDemo: boolean): DataScope {
  return includeDemo ? "with-demo" : "real";
}

/** Clear the cached public aggregations on this server instance. */
export function invalidatePublicStatsCache(): void {
  invalidateCache("public:*");
}

/**
 * Open public jobs per category id. `includeDemo` false counts real jobs only
 * (marketing pages, always); true also counts demo jobs (member pages while
 * demo mode is on).
 */
export function openJobCountsByCategory(includeDemo: boolean): Promise<ReadonlyMap<string, number>> {
  return memoizeWithTtl(`public:category-counts:${scopeOf(includeDemo)}`, PUBLIC_STATS_TTL_MS, async () => {
    await connectDB();
    const rows = await JobModel.aggregate<{ _id: Types.ObjectId | null; count: number }>([
      { $match: publicJobFilter(includeDemo) },
      { $group: { _id: "$category", count: { $sum: 1 } } },
    ]);
    const counts = new Map<string, number>();
    for (const row of rows) if (row._id) counts.set(row._id.toHexString(), row.count);
    return counts;
  });
}

const byCountThenName = (a: TrendingSkillDTO, b: TrendingSkillDTO) => b.jobCount - a.jobCount || a.name.localeCompare(b.name, "en");

function rankTrendingSkills(includeDemo: boolean): Promise<readonly TrendingSkillDTO[]> {
  return memoizeWithTtl(`public:trending-skills:${scopeOf(includeDemo)}`, PUBLIC_STATS_TTL_MS, async () => {
    await connectDB();
    const since = new Date(Date.now() - TRENDING_WINDOW_DAYS * DAY_MS);
    const rows = await JobModel.aggregate<{ _id: Types.ObjectId; count: number; genuine: number }>([
      { $match: { ...publicJobFilter(includeDemo), publishedAt: { $gte: since } } },
      { $project: { isDemo: 1, skills: { $setUnion: [{ $ifNull: ["$skills", []] }, []] } } },
      { $unwind: "$skills" },
      { $group: { _id: "$skills", count: { $sum: 1 }, genuine: { $sum: { $cond: [{ $eq: ["$isDemo", true] }, 0, 1] } } } },
      { $sort: { genuine: -1, count: -1, _id: 1 } },
      { $limit: TRENDING_MAX * 2 },
    ]);
    const countById = new Map(rows.map((row) => [row._id.toHexString(), row.count]));
    const genuineById = new Map(rows.map((row) => [row._id.toHexString(), row.genuine]));
    const skills = await getSkillsByIds([...countById.keys()]);
    return Object.freeze(
      skills
        .filter((skill) => skill.isActive)
        .map((skill) =>
          Object.freeze({ id: skill.id, name: skill.name, slug: skill.slug, jobCount: countById.get(skill.id) ?? 0 }),
        )
        // Skills genuine jobs ask for most come first; samples only break ties and fill the rest.
        .sort((a, b) => (genuineById.get(b.id) ?? 0) - (genuineById.get(a.id) ?? 0) || byCountThenName(a, b))
        .slice(0, TRENDING_MAX),
    );
  });
}

/**
 * Active skills ranked by the open public jobs published in the last 30 days
 * that ask for them: genuine jobs first, then all of them, ties by name.
 * `jobCount` counts every job in scope. Follows `includeDemo` like
 * `openJobCountsByCategory`.
 */
export async function listTrendingSkills(includeDemo: boolean, limit: number): Promise<TrendingSkillDTO[]> {
  const size = Number.isFinite(limit) && limit > 0 ? Math.min(Math.trunc(limit), TRENDING_MAX) : 0;
  if (size === 0) return [];
  const ranked = await rankTrendingSkills(includeDemo);
  return ranked.slice(0, size);
}

/** Trending skills as members see them (`/explore`): demo jobs count while demo mode shows them in the listings. */
export async function listExploreTrendingSkills(limit: number): Promise<TrendingSkillDTO[]> {
  const { demoMode } = await getDemoVisibility();
  return listTrendingSkills(demoMode, limit);
}
