import { Types } from "mongoose";
import { CategoryModel } from "@/server/models/category";
import { SkillModel } from "@/server/models/skill";
import type { SeedQuantities } from "@/server/seed";
import { TAXONOMY } from "@/server/taxonomy-data";

/**
 * Shared fixtures for the demo-data integration tests: the platform taxonomy
 * that `pnpm db:init` creates, and small seed quantities that keep every
 * relationship the full seed has (showcase scenarios included) while running
 * in a few seconds.
 */

export const SMALL_SEED: SeedQuantities = {
  freelancers: 40,
  clients: 12,
  jobs: 40,
  proposals: 160,
  contracts: 16,
  reviews: 14,
  messages: 200,
  portfolioProjects: 40,
  notifications: 120,
};

/** A fixed anchor so two runs can be compared field by field. */
export const TEST_ANCHOR = new Date("2026-12-01T06:30:00.000Z");

/** Insert every category and skill of the platform taxonomy (what `pnpm db:init` does on an empty database). */
export async function insertTaxonomy(): Promise<void> {
  const now = new Date();
  const categories = TAXONOMY.map((category) => ({
    _id: new Types.ObjectId(),
    name: category.name,
    slug: category.slug,
    description: category.description,
    icon: category.icon,
    order: category.order,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  }));
  await CategoryModel.insertMany(categories);
  const skills = TAXONOMY.flatMap((category, index) =>
    category.skills.map((skill) => ({
      name: skill.name,
      slug: skill.slug,
      category: categories[index]?._id,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    })),
  );
  await SkillModel.insertMany(skills);
}
