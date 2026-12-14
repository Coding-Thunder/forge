import "server-only";
import { getDemoVisibility } from "@/server/services/settings/demo";
import { listCategories, listSkills, type CategoryDTO } from "@/server/services/taxonomy";
import { openJobCountsByCategory } from "./job-stats";
import type { CategoryOverviewDTO, PublicCategoryDTO, PublicSkillRefDTO } from "./types";

/**
 * Categories for the public site (F1). The marketing pages (`/`,
 * `/categories`) only ever show counts of REAL open jobs, and only when there
 * is at least one (§17: no counts that include demo data); `/explore`, a
 * member page, shows the counts members see in the listings.
 */

/** Categories the home page shows. */
export const HOME_CATEGORY_LIMIT = 8;

function toPublicCategory(category: CategoryDTO, openJobCount: number | null): PublicCategoryDTO {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    description: category.description,
    icon: category.icon,
    openJobCount,
  };
}

/** A real-job count as the marketing pages show it: null for zero. */
function marketingCount(count: number | undefined): number | null {
  return count && count > 0 ? count : null;
}

/**
 * Every active category in display order with its active skills and, when it
 * has real open jobs, their count (`/categories`).
 */
export async function listCategoryOverview(): Promise<CategoryOverviewDTO[]> {
  const [categories, skills, counts] = await Promise.all([listCategories(), listSkills(), openJobCountsByCategory(false)]);
  const skillsByCategory = new Map<string, PublicSkillRefDTO[]>();
  for (const skill of skills) {
    const list = skillsByCategory.get(skill.categoryId) ?? [];
    list.push({ id: skill.id, name: skill.name, slug: skill.slug });
    skillsByCategory.set(skill.categoryId, list);
  }
  return categories.map((category) => ({
    ...toPublicCategory(category, marketingCount(counts.get(category.id))),
    skills: skillsByCategory.get(category.id) ?? [],
  }));
}

/**
 * The home page's categories: the active categories with the most real open
 * public jobs, then the rest in display order (`limit`, default 8).
 */
export async function listHomeCategories(limit: number = HOME_CATEGORY_LIMIT): Promise<PublicCategoryDTO[]> {
  const size = Number.isFinite(limit) && limit > 0 ? Math.trunc(limit) : 0;
  if (size === 0) return [];
  const [categories, counts] = await Promise.all([listCategories(), openJobCountsByCategory(false)]);
  return categories
    .map((category, index) => ({ category, index, count: counts.get(category.id) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .slice(0, size)
    .map(({ category, count }) => toPublicCategory(category, marketingCount(count)));
}

/**
 * Every active category in display order with the number of open jobs a
 * member finds in it (`/explore`): demo jobs count while demo mode shows
 * them in the listings.
 */
export async function listExploreCategories(): Promise<PublicCategoryDTO[]> {
  const { demoMode } = await getDemoVisibility();
  const [categories, counts] = await Promise.all([listCategories(), openJobCountsByCategory(demoMode)]);
  return categories.map((category) => toPublicCategory(category, counts.get(category.id) ?? 0));
}
