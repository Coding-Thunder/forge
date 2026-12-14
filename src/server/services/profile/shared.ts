import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { Actor } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { DemoRestrictedError, ForbiddenError, ValidationError } from "@/server/errors";
import { CategoryModel } from "@/server/models/category";
import { ClientProfileModel } from "@/server/models/client-profile";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { SkillModel } from "@/server/models/skill";

/**
 * Helpers shared by the profile, portfolio, account and onboarding services
 * (F3): who may edit, profile creation, and taxonomy checks.
 */

/** Showcase demo accounts are shared by many visitors, so their profiles and settings stay as seeded. */
export function assertCanEditOwnAccount(actor: Actor): void {
  if (actor.isDemo) {
    throw new DemoRestrictedError("This is a sample account in FORGE's simulated marketplace, so its profile and settings can't be changed.");
  }
}

export function assertFreelancer(actor: Pick<Actor, "role">): void {
  if (actor.role !== "FREELANCER") throw new ForbiddenError("Only freelancer accounts have a freelancer profile.");
}

export function assertClient(actor: Pick<Actor, "role">): void {
  if (actor.role !== "CLIENT") throw new ForbiddenError("Only client accounts have a company profile.");
}

/** Creates the empty freelancer profile when it does not exist yet (schema defaults apply). */
export async function ensureFreelancerProfile(userId: string, isDemo: boolean, session: ClientSession | null): Promise<void> {
  await FreelancerProfileModel.updateOne(
    { user: toObjectId(userId) },
    { $setOnInsert: { isDemo } },
    { upsert: true, setDefaultsOnInsert: true, session: session ?? undefined },
  );
}

/** Creates the empty client profile when it does not exist yet (schema defaults apply). */
export async function ensureClientProfile(userId: string, isDemo: boolean, session: ClientSession | null): Promise<void> {
  await ClientProfileModel.updateOne(
    { user: toObjectId(userId) },
    { $setOnInsert: { isDemo } },
    { upsert: true, setDefaultsOnInsert: true, session: session ?? undefined },
  );
}

function hexSet(ids: readonly (Types.ObjectId | string)[] | undefined): Set<string> {
  return new Set((ids ?? []).map((id) => (typeof id === "string" ? id.toLowerCase() : id.toHexString())));
}

/**
 * A category that can be chosen: active, or the one already saved (a
 * category retired later stays valid on the record that uses it).
 * Throws a ValidationError on `field` otherwise.
 */
export async function usableCategoryId(
  categoryId: string,
  options: { field: string; current?: Types.ObjectId | null },
): Promise<Types.ObjectId> {
  if (options.current && options.current.toHexString() === categoryId.toLowerCase()) return options.current;
  const exists = await CategoryModel.exists({ _id: toObjectId(categoryId), isActive: true });
  if (!exists) throw new ValidationError(undefined, { [options.field]: ["Choose a category from the list."] });
  return toObjectId(categoryId);
}

/** Like `usableCategoryId` for several categories, in the order given. */
export async function usableCategoryIds(
  categoryIds: readonly string[],
  options: { field: string; current?: readonly Types.ObjectId[] },
): Promise<Types.ObjectId[]> {
  const current = hexSet(options.current);
  const toCheck = categoryIds.filter((id) => !current.has(id.toLowerCase()));
  if (toCheck.length > 0) {
    const found = await CategoryModel.countDocuments({ _id: { $in: toCheck.map(toObjectId) }, isActive: true });
    if (found !== new Set(toCheck.map((id) => id.toLowerCase())).size) {
      throw new ValidationError(undefined, { [options.field]: ["One of the categories is no longer available. Choose again."] });
    }
  }
  return categoryIds.map(toObjectId);
}

/** Skills that can be chosen: active ones, plus any already saved on the record. In the order given. */
export async function usableSkillIds(
  skillIds: readonly string[],
  options: { field: string; current?: readonly Types.ObjectId[] },
): Promise<Types.ObjectId[]> {
  const current = hexSet(options.current);
  const toCheck = [...new Set(skillIds.map((id) => id.toLowerCase()))].filter((id) => !current.has(id));
  if (toCheck.length > 0) {
    const found = await SkillModel.countDocuments({ _id: { $in: toCheck.map(toObjectId) }, isActive: true });
    if (found !== toCheck.length) {
      throw new ValidationError(undefined, { [options.field]: ["One of the skills is no longer available. Choose again."] });
    }
  }
  return skillIds.map(toObjectId);
}
