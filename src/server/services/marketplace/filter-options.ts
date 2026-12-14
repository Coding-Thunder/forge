import "server-only";
import { listCategories, listSkills } from "@/server/services/taxonomy";

/** An option of a marketplace filter (slug value, display label, optional group heading). */
export interface FilterOptionDTO {
  value: string;
  label: string;
  group?: string;
}

export interface MarketplaceFilterOptions {
  categories: FilterOptionDTO[];
  /** Active skills by name, grouped under their category. */
  skills: FilterOptionDTO[];
}

/** Category and skill options for the job and freelancer filters (active taxonomy only, from the cache). */
export async function getMarketplaceFilterOptions(): Promise<MarketplaceFilterOptions> {
  const [categories, skills] = await Promise.all([listCategories(), listSkills()]);
  const categoryName = new Map(categories.map((category) => [category.id, category.name]));
  const categoryRank = new Map(categories.map((category, index) => [category.id, index]));
  // Skills of inactive categories go last; within a category, skills stay in name order.
  const rank = (categoryId: string) => categoryRank.get(categoryId) ?? categories.length;
  const ordered = [...skills].sort((a, b) => rank(a.categoryId) - rank(b.categoryId));
  return {
    categories: categories.map((category) => ({ value: category.slug, label: category.name })),
    skills: ordered.map((skill) => {
      const group = categoryName.get(skill.categoryId);
      return group ? { value: skill.slug, label: skill.name, group } : { value: skill.slug, label: skill.name };
    }),
  };
}
