import { describe, expect, it } from "vitest";
import { CATEGORY_ICON_NAMES, categoryIcon, DEFAULT_CATEGORY_ICON, isCategoryIconName } from "@/lib/domain/category-icons";
import { LIMITS } from "@/lib/domain/limits";
import { isValidSlug } from "@/lib/slug";
import { TAXONOMY } from "@/server/taxonomy-data";

describe("taxonomy seed data", () => {
  it("has at least 14 categories with 10 to 25 skills each", () => {
    expect(TAXONOMY.length).toBeGreaterThanOrEqual(14);
    for (const category of TAXONOMY) {
      expect(category.skills.length, category.slug).toBeGreaterThanOrEqual(10);
      expect(category.skills.length, category.slug).toBeLessThanOrEqual(25);
    }
  });

  it("uses valid, unique category slugs and orders", () => {
    const slugs = TAXONOMY.map((category) => category.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs.every(isValidSlug)).toBe(true);
    const orders = TAXONOMY.map((category) => category.order);
    expect([...orders].sort((a, b) => a - b)).toEqual(orders);
    expect(new Set(orders).size).toBe(orders.length);
  });

  it("uses skill slugs that are valid and unique across all categories", () => {
    const slugs = TAXONOMY.flatMap((category) => category.skills.map((skill) => skill.slug));
    expect(slugs.every(isValidSlug)).toBe(true);
    const duplicates = slugs.filter((slug, index) => slugs.indexOf(slug) !== index);
    expect(duplicates).toEqual([]);
  });

  it("fits the model limits", () => {
    for (const category of TAXONOMY) {
      expect(category.name.length).toBeLessThanOrEqual(LIMITS.category.nameMax);
      expect(category.description.length).toBeGreaterThan(20);
      expect(category.description.length).toBeLessThanOrEqual(LIMITS.category.descriptionMax);
      for (const skill of category.skills) {
        expect(skill.name.length).toBeLessThanOrEqual(LIMITS.skill.nameMax);
        expect(skill.slug.length).toBeLessThanOrEqual(LIMITS.skill.slugMax);
      }
    }
  });

  it("uses a known lucide icon for every category", () => {
    for (const category of TAXONOMY) {
      expect(isCategoryIconName(category.icon), category.slug).toBe(true);
    }
  });
});

describe("category icons", () => {
  it("resolves known names and falls back for unknown ones", () => {
    expect(CATEGORY_ICON_NAMES).toContain(DEFAULT_CATEGORY_ICON);
    expect(categoryIcon("code-xml")).toBeDefined();
    expect(categoryIcon("not-an-icon")).toBe(categoryIcon(DEFAULT_CATEGORY_ICON));
    expect(isCategoryIconName("not-an-icon")).toBe(false);
  });
});
