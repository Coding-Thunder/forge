import "server-only";
import { isValidSlug } from "@/lib/slug";
import { invalidateCache, memoizeWithTtl } from "@/server/cache";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toId, toObjectId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { CategoryModel, type CategoryAttrs } from "@/server/models/category";
import { SkillModel, type SkillAttrs } from "@/server/models/skill";
import type { CategoryDTO, SkillDTO } from "./types";

export type { CategoryDTO, SkillDTO } from "./types";

/**
 * Taxonomy read side (categories and skills). The whole taxonomy is small, so
 * each list is loaded once and cached for 60 seconds per server instance under
 * "taxonomy:*"; lookups by slug or id that miss the cache check the database,
 * so entries created on another instance are found immediately.
 *
 * Writes live in `./admin.ts` (F8), which calls `invalidateTaxonomyCache()`.
 * Returned objects are shared and frozen: copy before changing anything.
 */

const CATEGORIES_KEY = "taxonomy:categories";
const SKILLS_KEY = "taxonomy:skills";
const CACHE_TTL_MS = 60_000;

export const SKILL_SEARCH_DEFAULT_LIMIT = 10;
export const SKILL_SEARCH_MAX_LIMIT = 50;
const SKILL_SEARCH_MAX_QUERY_LENGTH = 60;

interface SkillCatalog {
  all: readonly SkillDTO[];
  byId: ReadonlyMap<string, SkillDTO>;
}

function toCategoryDTO(doc: LeanDocument<CategoryAttrs>): CategoryDTO {
  return Object.freeze({
    id: toId(doc._id),
    name: doc.name,
    slug: doc.slug,
    description: doc.description ?? "",
    icon: doc.icon,
    order: doc.order ?? 0,
    isActive: doc.isActive !== false,
  });
}

function toSkillDTO(doc: LeanDocument<SkillAttrs>): SkillDTO {
  return Object.freeze({
    id: toId(doc._id),
    name: doc.name,
    slug: doc.slug,
    categoryId: toId(doc.category),
    isActive: doc.isActive !== false,
  });
}

const byOrderThenName = (a: CategoryDTO, b: CategoryDTO) => a.order - b.order || a.name.localeCompare(b.name, "en");
const byName = (a: SkillDTO, b: SkillDTO) => a.name.localeCompare(b.name, "en");

function allCategories(): Promise<readonly CategoryDTO[]> {
  return memoizeWithTtl(CATEGORIES_KEY, CACHE_TTL_MS, async () => {
    await connectDB();
    const docs = await CategoryModel.find({}).lean<LeanDocument<CategoryAttrs>[]>();
    return docs.map(toCategoryDTO).sort(byOrderThenName);
  });
}

function skillCatalog(): Promise<SkillCatalog> {
  return memoizeWithTtl(SKILLS_KEY, CACHE_TTL_MS, async () => {
    await connectDB();
    const docs = await SkillModel.find({}).lean<LeanDocument<SkillAttrs>[]>();
    const all = docs.map(toSkillDTO).sort(byName);
    return { all, byId: new Map(all.map((skill) => [skill.id, skill])) };
  });
}

/** Clear the cached taxonomy on this server instance (call after any category or skill write). */
export function invalidateTaxonomyCache(): void {
  invalidateCache("taxonomy:*");
}

/** Categories by display order, then name. Inactive ones only with `includeInactive`. */
export async function listCategories(options: { includeInactive?: boolean } = {}): Promise<CategoryDTO[]> {
  const categories = await allCategories();
  return categories.filter((category) => options.includeInactive || category.isActive);
}

/** A category by slug; null when missing, or inactive without `includeInactive`. */
export async function getCategoryBySlug(
  slug: string,
  options: { includeInactive?: boolean } = {},
): Promise<CategoryDTO | null> {
  const normalized = slug.trim().toLowerCase();
  if (!isValidSlug(normalized)) return null;
  let category = (await allCategories()).find((item) => item.slug === normalized) ?? null;
  if (!category) {
    await connectDB();
    const doc = await CategoryModel.findOne({ slug: normalized }).lean<LeanDocument<CategoryAttrs>>();
    category = doc ? toCategoryDTO(doc) : null;
  }
  if (!category || (!category.isActive && !options.includeInactive)) return null;
  return category;
}

/** A category by id, including inactive ones (existing jobs and profiles still show them). */
export async function getCategoryById(id: string): Promise<CategoryDTO | null> {
  if (!isObjectIdString(id)) return null;
  const normalized = id.toLowerCase();
  const cached = (await allCategories()).find((item) => item.id === normalized);
  if (cached) return cached;
  await connectDB();
  const doc = await CategoryModel.findById(toObjectId(normalized)).lean<LeanDocument<CategoryAttrs>>();
  return doc ? toCategoryDTO(doc) : null;
}

/** Skills by name, optionally of one category. Inactive ones only with `includeInactive`. */
export async function listSkills(
  options: { categoryId?: string; includeInactive?: boolean } = {},
): Promise<SkillDTO[]> {
  const { all } = await skillCatalog();
  const categoryId = options.categoryId?.toLowerCase();
  return all.filter(
    (skill) => (options.includeInactive || skill.isActive) && (!categoryId || skill.categoryId === categoryId),
  );
}

/**
 * Skills for the given ids, in the order given (duplicates and unknown or
 * malformed ids dropped). Includes inactive skills, because jobs and profiles
 * that already reference them must still display them.
 */
export async function getSkillsByIds(ids: readonly string[]): Promise<SkillDTO[]> {
  const wanted = [...new Set(ids.filter(isObjectIdString).map((id) => id.toLowerCase()))];
  if (wanted.length === 0) return [];
  const { byId } = await skillCatalog();
  const found = new Map<string, SkillDTO>();
  const missing: string[] = [];
  for (const id of wanted) {
    const skill = byId.get(id);
    if (skill) found.set(id, skill);
    else missing.push(id);
  }
  if (missing.length > 0) {
    await connectDB();
    const docs = await SkillModel.find({ _id: { $in: missing.map(toObjectId) } }).lean<LeanDocument<SkillAttrs>[]>();
    for (const doc of docs) {
      const skill = toSkillDTO(doc);
      found.set(skill.id, skill);
    }
  }
  return wanted.flatMap((id) => {
    const skill = found.get(id);
    return skill ? [skill] : [];
  });
}

function searchRank(skill: SkillDTO, query: string): number {
  const name = skill.name.toLowerCase();
  if (name === query || skill.slug === query) return 0;
  if (name.startsWith(query) || skill.slug.startsWith(query)) return 1;
  if (name.split(/[\s/().,+-]+/).some((word) => word.startsWith(query))) return 2;
  if (name.includes(query) || skill.slug.includes(query)) return 3;
  return -1;
}

/**
 * Active skills matching `q` for autocomplete: exact matches first, then
 * prefix, word-prefix and substring matches, each group by name. An empty
 * query returns nothing. `limit` defaults to 10 and is capped at 50.
 */
export async function searchSkills(q: string, limit = SKILL_SEARCH_DEFAULT_LIMIT): Promise<SkillDTO[]> {
  const query = q.trim().toLowerCase().slice(0, SKILL_SEARCH_MAX_QUERY_LENGTH);
  const max = Number.isFinite(limit)
    ? Math.min(Math.max(Math.trunc(limit), 1), SKILL_SEARCH_MAX_LIMIT)
    : SKILL_SEARCH_DEFAULT_LIMIT;
  if (!query) return [];
  const { all } = await skillCatalog();
  return all
    .filter((skill) => skill.isActive)
    .map((skill) => ({ skill, rank: searchRank(skill, query) }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || byName(a.skill, b.skill))
    .slice(0, max)
    .map((entry) => entry.skill);
}
