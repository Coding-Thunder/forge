import "server-only";
import type { ClientSession } from "mongoose";
import { slugify } from "@/lib/slug";
import type { CategoryFormValues, SkillFormValues } from "@/lib/validation/admin";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { CategoryModel, type CategoryAttrs } from "@/server/models/category";
import { JobModel } from "@/server/models/job";
import { SkillModel, type SkillAttrs } from "@/server/models/skill";
import { toRealmSplit, type RealmSplit } from "@/server/services/marketplace/realm";
import { invalidateTaxonomyCache } from "./index";
import type { CategoryDTO, SkillDTO } from "./types";

/**
 * Category and skill writes (F8, admin.taxonomy.manage). Slugs are unique
 * (categories among categories, skills across all skills). Deactivating hides
 * an entry from pickers and public lists but keeps every reference to it.
 * Every write is audited and clears the taxonomy cache.
 */

type LeanCategory = LeanDocument<CategoryAttrs>;
type LeanSkill = LeanDocument<SkillAttrs>;

function assertTaxonomyAdmin(viewer: Pick<Viewer, "role">): void {
  if (!can(viewer.role, "admin.taxonomy.manage")) throw new ForbiddenError();
}

export interface AdminCategoryDTO extends CategoryDTO {
  skillCount: number;
  activeSkillCount: number;
  /**
   * Jobs in this category (any status, deleted ones excluded), split by each
   * job's realm (§17): genuine and sample are never added together.
   */
  jobCount: RealmSplit;
}

export interface AdminSkillDTO extends SkillDTO {
  categoryName: string;
}

export interface AdminTaxonomyDTO {
  categories: AdminCategoryDTO[];
  skills: AdminSkillDTO[];
}

/** Every category and skill, active or not, read fresh (not cached). */
export async function getAdminTaxonomy(viewer: Pick<Viewer, "role">): Promise<AdminTaxonomyDTO> {
  assertTaxonomyAdmin(viewer);
  await connectDB();
  const [categories, skills, jobCounts] = await Promise.all([
    CategoryModel.find({}).sort({ order: 1, name: 1 }).lean<LeanCategory[]>(),
    SkillModel.find({}).sort({ name: 1 }).lean<LeanSkill[]>(),
    JobModel.aggregate<{ _id: { category: unknown; isDemo: boolean }; count: number }>([
      { $match: { deletedAt: null } },
      { $group: { _id: { category: "$category", isDemo: { $eq: ["$isDemo", true] } }, count: { $sum: 1 } } },
    ]),
  ]);
  const realmRowsByCategory = new Map<string, Array<{ _id: boolean; count: number }>>();
  for (const row of jobCounts) {
    const key = String(row._id.category);
    realmRowsByCategory.set(key, [...(realmRowsByCategory.get(key) ?? []), { _id: row._id.isDemo, count: row.count }]);
  }
  const names = new Map(categories.map((category) => [category._id.toHexString(), category.name]));
  const skillDTOs: AdminSkillDTO[] = skills.map((skill) => ({
    id: skill._id.toHexString(),
    name: skill.name,
    slug: skill.slug,
    categoryId: skill.category.toHexString(),
    categoryName: names.get(skill.category.toHexString()) ?? "Unknown category",
    isActive: skill.isActive !== false,
  }));
  return {
    categories: categories.map((category) => {
      const id = category._id.toHexString();
      const own = skillDTOs.filter((skill) => skill.categoryId === id);
      return {
        id,
        name: category.name,
        slug: category.slug,
        description: category.description ?? "",
        icon: category.icon,
        order: category.order ?? 0,
        isActive: category.isActive !== false,
        skillCount: own.length,
        activeSkillCount: own.filter((skill) => skill.isActive).length,
        jobCount: toRealmSplit(realmRowsByCategory.get(id) ?? []),
      };
    }),
    skills: skillDTOs,
  };
}

function slugOrThrow(slug: string | null, name: string, max: number): string {
  const value = slug ?? slugify(name, max);
  if (!value) throw new ValidationError(undefined, { slug: ["Enter a slug with letters or numbers."] });
  return value;
}

async function loadCategory(categoryId: string, session: ClientSession | null = null): Promise<LeanCategory> {
  if (!isObjectIdString(categoryId)) throw new NotFoundError("Category not found.");
  await connectDB();
  const category = await CategoryModel.findById(toObjectId(categoryId)).session(session).lean<LeanCategory>();
  if (!category) throw new NotFoundError("Category not found.");
  return category;
}

async function loadSkill(skillId: string): Promise<LeanSkill> {
  if (!isObjectIdString(skillId)) throw new NotFoundError("Skill not found.");
  await connectDB();
  const skill = await SkillModel.findById(toObjectId(skillId)).lean<LeanSkill>();
  if (!skill) throw new NotFoundError("Skill not found.");
  return skill;
}

async function assertCategorySlugFree(slug: string, exceptId: string | null): Promise<void> {
  const clash = await CategoryModel.exists({ slug, ...(exceptId ? { _id: { $ne: toObjectId(exceptId) } } : {}) });
  if (clash) throw new ValidationError(undefined, { slug: ["Another category already uses this slug."] });
}

async function assertSkillSlugFree(slug: string, exceptId: string | null): Promise<void> {
  const clash = await SkillModel.exists({ slug, ...(exceptId ? { _id: { $ne: toObjectId(exceptId) } } : {}) });
  if (clash) throw new ValidationError(undefined, { slug: ["Another skill already uses this slug."] });
}

// Categories --------------------------------------------------------------------------------

export async function createCategory(actor: Actor, values: CategoryFormValues): Promise<{ id: string; slug: string }> {
  assertTaxonomyAdmin(actor);
  await connectDB();
  const slug = slugOrThrow(values.slug, values.name, 100);
  await assertCategorySlugFree(slug, null);
  const last = await CategoryModel.findOne({}).sort({ order: -1 }).select({ order: 1 }).lean();
  const created = await withTransaction(async (session) => {
    const [category] = await CategoryModel.create(
      [
        {
          name: values.name,
          slug,
          description: values.description,
          icon: values.icon,
          order: (last?.order ?? 0) + 1,
          isActive: values.isActive,
        },
      ],
      { session },
    );
    await recordAudit({
      actor,
      action: "category.created",
      targetType: "category",
      targetId: category._id.toHexString(),
      metadata: { name: values.name, slug, isActive: values.isActive },
      session,
    });
    return category;
  });
  invalidateTaxonomyCache();
  return { id: created._id.toHexString(), slug };
}

export async function updateCategory(
  actor: Actor,
  values: CategoryFormValues & { categoryId: string },
): Promise<{ id: string; slug: string }> {
  assertTaxonomyAdmin(actor);
  const category = await loadCategory(values.categoryId);
  const slug = slugOrThrow(values.slug, values.name, 100);
  if (slug !== category.slug) await assertCategorySlugFree(slug, values.categoryId);
  const next = { name: values.name, slug, description: values.description, icon: values.icon, isActive: values.isActive };
  const changes = Object.entries(next)
    .filter(([key, value]) => category[key as keyof typeof next] !== value)
    .map(([field, to]) => ({ field, from: category[field as keyof typeof next] ?? null, to }));
  if (changes.length === 0) return { id: values.categoryId, slug };
  await withTransaction(async (session) => {
    const updated = await CategoryModel.findOneAndUpdate(
      { _id: category._id, updatedAt: category.updatedAt },
      { $set: next },
      { returnDocument: "after", session, runValidators: true },
    ).lean();
    if (!updated) throw new ConflictError("This category was just changed by someone else. Refresh the page and try again.");
    await recordAudit({
      actor,
      action: "category.updated",
      targetType: "category",
      targetId: category._id.toHexString(),
      metadata: { changes },
      session,
    });
  });
  invalidateTaxonomyCache();
  return { id: values.categoryId, slug };
}

export async function setCategoryActive(actor: Actor, input: { categoryId: string; isActive: boolean }): Promise<void> {
  assertTaxonomyAdmin(actor);
  const category = await loadCategory(input.categoryId);
  if ((category.isActive !== false) === input.isActive) {
    throw new ConflictError(input.isActive ? "This category is already active." : "This category is already inactive.");
  }
  await withTransaction(async (session) => {
    const updated = await CategoryModel.findOneAndUpdate(
      { _id: category._id, isActive: !input.isActive },
      { $set: { isActive: input.isActive } },
      { returnDocument: "after", session },
    ).lean();
    if (!updated) throw new ConflictError("This category was just changed. Refresh the page and try again.");
    await recordAudit({
      actor,
      action: input.isActive ? "category.activated" : "category.deactivated",
      targetType: "category",
      targetId: category._id.toHexString(),
      metadata: { name: category.name },
      session,
    });
  });
  invalidateTaxonomyCache();
}

/** Swaps the category with its neighbour above or below (by display order). */
export async function moveCategory(actor: Actor, input: { categoryId: string; direction: "UP" | "DOWN" }): Promise<void> {
  assertTaxonomyAdmin(actor);
  await loadCategory(input.categoryId);
  await withTransaction(async (session) => {
    const ordered = await CategoryModel.find({}).sort({ order: 1, name: 1 }).select({ order: 1, name: 1 }).session(session).lean();
    const index = ordered.findIndex((entry) => entry._id.toHexString() === input.categoryId);
    const neighbourIndex = input.direction === "UP" ? index - 1 : index + 1;
    if (index < 0 || neighbourIndex < 0 || neighbourIndex >= ordered.length) {
      throw new ConflictError(input.direction === "UP" ? "This category is already first." : "This category is already last.");
    }
    // Renumber densely so equal or missing order values cannot make a swap a no-op.
    const reordered = [...ordered];
    [reordered[index], reordered[neighbourIndex]] = [reordered[neighbourIndex], reordered[index]];
    await CategoryModel.bulkWrite(
      reordered.map((entry, position) => ({
        updateOne: { filter: { _id: entry._id }, update: { $set: { order: position + 1 } } },
      })),
      { session: session ?? undefined },
    );
    await recordAudit({
      actor,
      action: "category.reordered",
      targetType: "category",
      targetId: input.categoryId,
      metadata: { direction: input.direction, from: index + 1, to: neighbourIndex + 1 },
      session,
    });
  });
  invalidateTaxonomyCache();
}

// Skills ------------------------------------------------------------------------------------------

export async function createSkill(actor: Actor, values: SkillFormValues): Promise<{ id: string; slug: string }> {
  assertTaxonomyAdmin(actor);
  await loadCategory(values.categoryId);
  const slug = slugOrThrow(values.slug, values.name, 100);
  await assertSkillSlugFree(slug, null);
  const created = await withTransaction(async (session) => {
    const [skill] = await SkillModel.create(
      [{ name: values.name, slug, category: toObjectId(values.categoryId), isActive: values.isActive }],
      { session },
    );
    await recordAudit({
      actor,
      action: "skill.created",
      targetType: "skill",
      targetId: skill._id.toHexString(),
      metadata: { name: values.name, slug, categoryId: values.categoryId, isActive: values.isActive },
      session,
    });
    return skill;
  });
  invalidateTaxonomyCache();
  return { id: created._id.toHexString(), slug };
}

export async function updateSkill(actor: Actor, values: SkillFormValues & { skillId: string }): Promise<{ id: string; slug: string }> {
  assertTaxonomyAdmin(actor);
  const skill = await loadSkill(values.skillId);
  if (values.categoryId !== skill.category.toHexString()) await loadCategory(values.categoryId);
  const slug = slugOrThrow(values.slug, values.name, 100);
  if (slug !== skill.slug) await assertSkillSlugFree(slug, values.skillId);
  const changes = [
    { field: "name", from: skill.name, to: values.name },
    { field: "slug", from: skill.slug, to: slug },
    { field: "categoryId", from: skill.category.toHexString(), to: values.categoryId },
    { field: "isActive", from: skill.isActive !== false, to: values.isActive },
  ].filter((change) => change.from !== change.to);
  if (changes.length === 0) return { id: values.skillId, slug };
  await withTransaction(async (session) => {
    const updated = await SkillModel.findOneAndUpdate(
      { _id: skill._id, updatedAt: skill.updatedAt },
      { $set: { name: values.name, slug, category: toObjectId(values.categoryId), isActive: values.isActive } },
      { returnDocument: "after", session, runValidators: true },
    ).lean();
    if (!updated) throw new ConflictError("This skill was just changed by someone else. Refresh the page and try again.");
    await recordAudit({
      actor,
      action: "skill.updated",
      targetType: "skill",
      targetId: skill._id.toHexString(),
      metadata: { changes },
      session,
    });
  });
  invalidateTaxonomyCache();
  return { id: values.skillId, slug };
}

export async function setSkillActive(actor: Actor, input: { skillId: string; isActive: boolean }): Promise<void> {
  assertTaxonomyAdmin(actor);
  const skill = await loadSkill(input.skillId);
  if ((skill.isActive !== false) === input.isActive) {
    throw new ConflictError(input.isActive ? "This skill is already active." : "This skill is already inactive.");
  }
  await withTransaction(async (session) => {
    const updated = await SkillModel.findOneAndUpdate(
      { _id: skill._id, isActive: !input.isActive },
      { $set: { isActive: input.isActive } },
      { returnDocument: "after", session },
    ).lean();
    if (!updated) throw new ConflictError("This skill was just changed. Refresh the page and try again.");
    await recordAudit({
      actor,
      action: input.isActive ? "skill.activated" : "skill.deactivated",
      targetType: "skill",
      targetId: skill._id.toHexString(),
      metadata: { name: skill.name },
      session,
    });
  });
  invalidateTaxonomyCache();
}
