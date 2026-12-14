"use server";

import { revalidatePath } from "next/cache";
import {
  createCategorySchema,
  createSkillSchema,
  moveCategorySchema,
  setCategoryActiveSchema,
  setSkillActiveSchema,
  updateCategorySchema,
  updateSkillSchema,
} from "@/lib/validation/admin";
import { createAction } from "@/server/actions/_lib/action";
import {
  createCategory,
  createSkill,
  moveCategory,
  setCategoryActive,
  setSkillActive,
  updateCategory,
  updateSkill,
} from "@/server/services/taxonomy/admin";

/** Categories and skills (F8, admin.taxonomy.manage). Public pages that list them are refreshed too. */

function revalidateTaxonomy(): void {
  revalidatePath("/admin/categories");
  revalidatePath("/categories", "layout");
  revalidatePath("/");
  revalidatePath("/jobs");
  revalidatePath("/freelancers");
}

const RATE = { limit: 120, windowSec: 600 };

export const createCategoryAction = createAction({
  name: "admin.create_category",
  schema: createCategorySchema,
  permission: "admin.taxonomy.manage",
  rateLimit: RATE,
  successMessage: "Category created.",
  handler: async (input, { actor }) => {
    const result = await createCategory(actor, input);
    revalidateTaxonomy();
    return result;
  },
});

export const updateCategoryAction = createAction({
  name: "admin.update_category",
  schema: updateCategorySchema,
  permission: "admin.taxonomy.manage",
  rateLimit: RATE,
  successMessage: "Category saved.",
  handler: async (input, { actor }) => {
    const result = await updateCategory(actor, input);
    revalidateTaxonomy();
    return result;
  },
});

export const moveCategoryAction = createAction({
  name: "admin.move_category",
  schema: moveCategorySchema,
  permission: "admin.taxonomy.manage",
  rateLimit: RATE,
  handler: async (input, { actor }): Promise<{ moved: true }> => {
    await moveCategory(actor, input);
    revalidateTaxonomy();
    return { moved: true };
  },
});

export const setCategoryActiveAction = createAction({
  name: "admin.set_category_active",
  schema: setCategoryActiveSchema,
  permission: "admin.taxonomy.manage",
  rateLimit: RATE,
  successMessage: (data: { isActive: boolean }) => (data.isActive ? "Category activated." : "Category deactivated. Existing jobs keep it."),
  handler: async (input, { actor }): Promise<{ isActive: boolean }> => {
    await setCategoryActive(actor, input);
    revalidateTaxonomy();
    return { isActive: input.isActive };
  },
});

export const createSkillAction = createAction({
  name: "admin.create_skill",
  schema: createSkillSchema,
  permission: "admin.taxonomy.manage",
  rateLimit: RATE,
  successMessage: "Skill created.",
  handler: async (input, { actor }) => {
    const result = await createSkill(actor, input);
    revalidateTaxonomy();
    return result;
  },
});

export const updateSkillAction = createAction({
  name: "admin.update_skill",
  schema: updateSkillSchema,
  permission: "admin.taxonomy.manage",
  rateLimit: RATE,
  successMessage: "Skill saved.",
  handler: async (input, { actor }) => {
    const result = await updateSkill(actor, input);
    revalidateTaxonomy();
    return result;
  },
});

export const setSkillActiveAction = createAction({
  name: "admin.set_skill_active",
  schema: setSkillActiveSchema,
  permission: "admin.taxonomy.manage",
  rateLimit: RATE,
  successMessage: (data: { isActive: boolean }) => (data.isActive ? "Skill activated." : "Skill deactivated. Profiles and jobs keep it."),
  handler: async (input, { actor }): Promise<{ isActive: boolean }> => {
    await setSkillActive(actor, input);
    revalidateTaxonomy();
    return { isActive: input.isActive };
  },
});
