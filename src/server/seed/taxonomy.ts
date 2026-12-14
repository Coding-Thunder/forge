import "server-only";
import type { Types } from "mongoose";
import { connectDB } from "@/server/db/connect";
import { ValidationError } from "@/server/errors";
import { CategoryModel } from "@/server/models/category";
import { SkillModel } from "@/server/models/skill";
import { CATEGORY_CONTENT, categoryWeight, genericCategoryContent, type CategoryContent } from "./content";

/**
 * The active taxonomy as the generator sees it: categories with at least one
 * active skill, each paired with its demo writing. Demo data only ever
 * references categories and skills that exist in the database.
 */

export interface TaxonomySkill {
  id: Types.ObjectId;
  slug: string;
  name: string;
  categorySlug: string;
}

export interface TaxonomyCategory {
  id: Types.ObjectId;
  slug: string;
  name: string;
  skills: TaxonomySkill[];
  content: CategoryContent;
  weight: number;
}

export interface Taxonomy {
  categories: TaxonomyCategory[];
  categoryBySlug: Map<string, TaxonomyCategory>;
  categoryById: Map<string, TaxonomyCategory>;
  skillBySlug: Map<string, TaxonomySkill>;
  skillById: Map<string, TaxonomySkill>;
}

export const EMPTY_TAXONOMY_MESSAGE = "The taxonomy has no active categories with skills. Run pnpm db:init first.";

interface CategoryRow {
  _id: Types.ObjectId;
  slug: string;
  name: string;
}

interface SkillRow extends CategoryRow {
  category: Types.ObjectId;
}

/** The generator's view of categories and skills (sorted categories, skills grouped by category). */
export function buildTaxonomy(categories: readonly CategoryRow[], skills: readonly SkillRow[]): Taxonomy {
  const skillsByCategory = new Map<string, TaxonomySkill[]>();
  const categorySlugById = new Map(categories.map((category) => [category._id.toHexString(), category.slug]));
  for (const skill of skills) {
    const categoryId = skill.category.toHexString();
    const categorySlug = categorySlugById.get(categoryId);
    if (!categorySlug) continue;
    const list = skillsByCategory.get(categoryId) ?? [];
    list.push({ id: skill._id, slug: skill.slug, name: skill.name, categorySlug });
    skillsByCategory.set(categoryId, list);
  }

  const result: TaxonomyCategory[] = [];
  for (const category of categories) {
    const categorySkills = skillsByCategory.get(category._id.toHexString()) ?? [];
    if (categorySkills.length === 0) continue;
    const content =
      CATEGORY_CONTENT.get(category.slug) ??
      genericCategoryContent(category, categorySkills.map((skill) => skill.slug));
    result.push({
      id: category._id,
      slug: category.slug,
      name: category.name,
      skills: categorySkills,
      content,
      weight: categoryWeight(category.slug),
    });
  }
  if (result.length === 0) throw new ValidationError(EMPTY_TAXONOMY_MESSAGE);

  const allSkills = result.flatMap((category) => category.skills);
  return {
    categories: result,
    categoryBySlug: new Map(result.map((category) => [category.slug, category])),
    categoryById: new Map(result.map((category) => [category.id.toHexString(), category])),
    skillBySlug: new Map(allSkills.map((skill) => [skill.slug, skill])),
    skillById: new Map(allSkills.map((skill) => [skill.id.toHexString(), skill])),
  };
}

/** The active taxonomy from the database (throws ValidationError when it is empty). */
export async function loadTaxonomy(): Promise<Taxonomy> {
  await connectDB();
  const [categories, skills] = await Promise.all([
    CategoryModel.find({ isActive: true }).sort({ order: 1, slug: 1 }).select({ name: 1, slug: 1 }).lean(),
    SkillModel.find({ isActive: true }).sort({ slug: 1 }).select({ name: 1, slug: 1, category: 1 }).lean(),
  ]);
  return buildTaxonomy(categories, skills);
}
