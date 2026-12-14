import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { CompanyDetails, HiringPreferences, UpdateCompanyProfile } from "@/lib/validation/profile";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ClientProfileModel } from "@/server/models/client-profile";
import { recomputeProfileCompletion } from "./completion";
import { assertCanEditOwnAccount, assertClient, usableCategoryIds } from "./shared";

/**
 * Client profile writes (F3): company details (onboarding step 5 and the
 * client settings), hiring preferences (onboarding step 7 and settings).
 * Every write recomputes the profile completion in the same transaction.
 */

type ProfileSet = Record<string, unknown>;

/** The $set for company details (onboarding step 5). */
export function companyDetailsSet(input: CompanyDetails): ProfileSet {
  return {
    companyName: input.companyName,
    companySize: input.companySize,
    industry: input.industry,
    website: input.website,
    description: input.description,
  };
}

/** The $set for hiring preferences (categories checked against the taxonomy). */
export async function hiringPreferencesSet(userId: string, input: HiringPreferences): Promise<ProfileSet> {
  const current = await ClientProfileModel.findOne({ user: toObjectId(userId) })
    .select({ "hiringPreferences.categories": 1 })
    .lean<{ hiringPreferences?: { categories?: Types.ObjectId[] } }>();
  const categories = await usableCategoryIds(input.categoryIds, { field: "categoryIds", current: current?.hiringPreferences?.categories });
  return {
    "hiringPreferences.categories": categories,
    "hiringPreferences.typicalBudget": input.typicalBudget,
    "hiringPreferences.preferredExperience": input.preferredExperience,
  };
}

/** Writes `set` to the actor's client profile, creating it if needed. */
export async function applyClientProfileSet(actor: Pick<Actor, "id" | "isDemo">, set: ProfileSet, session: ClientSession | null): Promise<void> {
  await ClientProfileModel.updateOne(
    { user: toObjectId(actor.id) },
    { $set: set, $setOnInsert: { isDemo: actor.isDemo } },
    { upsert: true, setDefaultsOnInsert: true, runValidators: true, session: session ?? undefined },
  );
}

async function saveClientProfile(actor: Actor, set: ProfileSet): Promise<{ profileCompletion: number }> {
  const profileCompletion = await withTransaction(async (session) => {
    await applyClientProfileSet(actor, set, session);
    return recomputeProfileCompletion(actor.id, session);
  });
  return { profileCompletion };
}

/** Client settings: company details and location. */
export async function updateCompanyProfile(actor: Actor, input: UpdateCompanyProfile): Promise<{ profileCompletion: number }> {
  assertCanEditOwnAccount(actor);
  assertClient(actor);
  await connectDB();
  return saveClientProfile(actor, { ...companyDetailsSet(input), "location.country": input.country, "location.city": input.city });
}

/** Client settings: hiring preferences. */
export async function updateHiringPreferences(actor: Actor, input: HiringPreferences): Promise<{ profileCompletion: number }> {
  assertCanEditOwnAccount(actor);
  assertClient(actor);
  await connectDB();
  return saveClientProfile(actor, await hiringPreferencesSet(actor.id, input));
}
