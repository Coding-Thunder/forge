import { describe, expect, it } from "vitest";
import { CategoryModel } from "@/server/models/category";
import { SkillModel } from "@/server/models/skill";
import {
  getCategoryById,
  getCategoryBySlug,
  getSkillsByIds,
  invalidateTaxonomyCache,
  listCategories,
  listSkills,
  SKILL_SEARCH_MAX_LIMIT,
  searchSkills,
} from "@/server/services/taxonomy";
import { createCategory, createSkill } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";

setupTestDatabase();

async function seedTaxonomy() {
  const design = await createCategory({ name: "Design and creative", slug: "design-and-creative", icon: "palette", order: 20 });
  const web = await createCategory({ name: "Web development", slug: "web-development", icon: "code-xml", order: 10 });
  const retired = await createCategory({ name: "Retired category", slug: "retired-category", order: 5, isActive: false });
  const react = await createSkill({ name: "React", slug: "react", category: web._id });
  const reactNative = await createSkill({ name: "React Native", slug: "react-native", category: web._id });
  const nextjs = await createSkill({ name: "Next.js", slug: "next-js", category: web._id });
  const figma = await createSkill({ name: "Figma", slug: "figma", category: design._id });
  const uiDesign = await createSkill({ name: "UI design", slug: "ui-design", category: design._id });
  const flash = await createSkill({ name: "Adobe Flash", slug: "adobe-flash", category: design._id, isActive: false });
  return { design, web, retired, react, reactNative, nextjs, figma, uiDesign, flash };
}

describe("categories", () => {
  it("lists active categories by order, inactive ones on request", async () => {
    await seedTaxonomy();
    expect((await listCategories()).map((category) => category.slug)).toEqual(["web-development", "design-and-creative"]);
    expect((await listCategories({ includeInactive: true })).map((category) => category.slug)).toEqual([
      "retired-category",
      "web-development",
      "design-and-creative",
    ]);
  });

  it("returns plain DTOs", async () => {
    const { web } = await seedTaxonomy();
    const [first] = await listCategories();
    expect(first).toEqual({
      id: web._id.toHexString(),
      name: "Web development",
      slug: "web-development",
      description: web.description,
      icon: "code-xml",
      order: 10,
      isActive: true,
    });
  });

  it("finds a category by slug, hiding inactive ones unless asked", async () => {
    await seedTaxonomy();
    expect((await getCategoryBySlug("web-development"))?.name).toBe("Web development");
    expect(await getCategoryBySlug(" WEB-DEVELOPMENT ")).not.toBeNull();
    expect(await getCategoryBySlug("retired-category")).toBeNull();
    expect((await getCategoryBySlug("retired-category", { includeInactive: true }))?.isActive).toBe(false);
    expect(await getCategoryBySlug("no-such-category")).toBeNull();
    expect(await getCategoryBySlug("../../etc")).toBeNull();
  });

  it("finds a category by id, including inactive ones", async () => {
    const { retired } = await seedTaxonomy();
    expect((await getCategoryById(retired._id.toHexString()))?.slug).toBe("retired-category");
    expect(await getCategoryById("not-an-id")).toBeNull();
  });

  it("serves lists from the cache until invalidated, but finds new slugs at once", async () => {
    await seedTaxonomy();
    expect(await listCategories()).toHaveLength(2);
    await CategoryModel.create({ name: "Legal", slug: "legal", icon: "scale", order: 30 });
    expect(await listCategories()).toHaveLength(2);
    expect((await getCategoryBySlug("legal"))?.name).toBe("Legal");
    invalidateTaxonomyCache();
    expect(await listCategories()).toHaveLength(3);
  });
});

describe("skills", () => {
  it("lists active skills by name, optionally for one category", async () => {
    const { web } = await seedTaxonomy();
    expect((await listSkills()).map((skill) => skill.name)).toEqual(["Figma", "Next.js", "React", "React Native", "UI design"]);
    expect((await listSkills({ categoryId: web._id.toHexString() })).map((skill) => skill.slug)).toEqual([
      "next-js",
      "react",
      "react-native",
    ]);
    expect((await listSkills({ includeInactive: true })).map((skill) => skill.slug)).toContain("adobe-flash");
  });

  it("gets skills by id in the order given, including inactive ones", async () => {
    const { figma, react, flash } = await seedTaxonomy();
    const ids = [flash, react, figma, react].map((skill) => skill._id.toHexString());
    const skills = await getSkillsByIds([...ids, "not-an-id", "64b7f0c2a1b2c3d4e5f60718"]);
    expect(skills.map((skill) => skill.slug)).toEqual(["adobe-flash", "react", "figma"]);
    expect(skills[0]).toEqual({
      id: flash._id.toHexString(),
      name: "Adobe Flash",
      slug: "adobe-flash",
      categoryId: flash.category.toHexString(),
      isActive: false,
    });
    expect(await getSkillsByIds([])).toEqual([]);
  });

  it("finds skills created after the cache was filled", async () => {
    const { web } = await seedTaxonomy();
    await listSkills();
    const vue = await SkillModel.create({ name: "Vue.js", slug: "vue-js", category: web._id });
    const [found] = await getSkillsByIds([vue._id.toHexString()]);
    expect(found?.slug).toBe("vue-js");
  });

  it("searches active skills: exact, then prefix, then word and substring matches", async () => {
    await seedTaxonomy();
    expect((await searchSkills("react")).map((skill) => skill.name)).toEqual(["React", "React Native"]);
    expect((await searchSkills("native")).map((skill) => skill.name)).toEqual(["React Native"]);
    expect((await searchSkills("DESIGN")).map((skill) => skill.name)).toEqual(["UI design"]);
    expect((await searchSkills("ig")).map((skill) => skill.name)).toEqual(["Figma", "UI design"]);
    expect(await searchSkills("flash")).toEqual([]);
    expect(await searchSkills("   ")).toEqual([]);
  });

  it("limits search results", async () => {
    const { web } = await seedTaxonomy();
    await Promise.all(
      Array.from({ length: 60 }, (_, index) =>
        createSkill({ name: `Testing tool ${index + 1}`, slug: `testing-tool-${index + 1}`, category: web._id }),
      ),
    );
    expect(await searchSkills("testing", 3)).toHaveLength(3);
    expect(await searchSkills("testing", 500)).toHaveLength(SKILL_SEARCH_MAX_LIMIT);
    expect(await searchSkills("testing", 0)).toHaveLength(1);
    expect(await searchSkills("testing")).toHaveLength(10);
  });
});
