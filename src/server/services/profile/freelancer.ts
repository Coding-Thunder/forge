import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { FreelancerDetails } from "@/lib/validation/onboarding";
import type { FreelancerProfileSection, UpdateFreelancerProfile } from "@/lib/validation/profile";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { recomputeProfileCompletion } from "./completion";
import { assertCanEditOwnAccount, assertFreelancer, usableCategoryId, usableSkillIds } from "./shared";

/**
 * Freelancer profile writes (F3). The profile editor saves one section at a
 * time; onboarding step 4 saves the professional details. Every write
 * recomputes the profile completion in the same transaction.
 */

type ProfileSet = Record<string, unknown>;

interface SavedTaxonomy {
  primaryCategory?: Types.ObjectId | null;
  skills?: Types.ObjectId[];
}

async function savedTaxonomy(userId: string, session: ClientSession | null = null): Promise<SavedTaxonomy | null> {
  return FreelancerProfileModel.findOne({ user: toObjectId(userId) }).select({ primaryCategory: 1, skills: 1 }).session(session).lean();
}

/** The $set for onboarding step 4 (taxonomy checked). */
export async function freelancerDetailsSet(userId: string, input: FreelancerDetails): Promise<ProfileSet> {
  const current = await savedTaxonomy(userId);
  const [primaryCategory, skills] = await Promise.all([
    usableCategoryId(input.primaryCategoryId, { field: "primaryCategoryId", current: current?.primaryCategory }),
    usableSkillIds(input.skillIds, { field: "skillIds", current: current?.skills }),
  ]);
  return {
    headline: input.headline,
    bio: input.bio,
    primaryCategory,
    skills,
    experienceLevel: input.experienceLevel,
    yearsExperience: input.yearsExperience,
    hourlyRate: input.hourlyRate,
    availability: input.availability,
  };
}

/** The $set for one section of the profile editor (taxonomy checked). */
async function sectionSet(userId: string, input: UpdateFreelancerProfile): Promise<ProfileSet> {
  switch (input.section) {
    case "about":
      return { headline: input.headline, bio: input.bio, "location.country": input.country, "location.city": input.city };
    case "skills": {
      const current = await savedTaxonomy(userId);
      const [primaryCategory, skills] = await Promise.all([
        usableCategoryId(input.primaryCategoryId, { field: "primaryCategoryId", current: current?.primaryCategory }),
        usableSkillIds(input.skillIds, { field: "skillIds", current: current?.skills }),
      ]);
      return { primaryCategory, skills, hourlyRate: input.hourlyRate, availability: input.availability };
    }
    case "experience":
      return { experienceLevel: input.experienceLevel, yearsExperience: input.yearsExperience };
    case "education":
      return { education: input.education };
    case "certifications":
      return { certifications: input.certifications };
    case "languages":
      return { languages: input.languages };
    case "links":
      return { links: input.links };
    case "visibility":
      return { visibility: input.visibility };
  }
}

/** Writes `set` to the actor's freelancer profile, creating it if needed. */
export async function applyFreelancerProfileSet(
  actor: Pick<Actor, "id" | "isDemo">,
  set: ProfileSet,
  session: ClientSession | null,
): Promise<void> {
  await FreelancerProfileModel.updateOne(
    { user: toObjectId(actor.id) },
    { $set: set, $setOnInsert: { isDemo: actor.isDemo } },
    { upsert: true, setDefaultsOnInsert: true, runValidators: true, session: session ?? undefined },
  );
}

/** Saves one section of the actor's own freelancer profile. */
export async function updateFreelancerProfileSection(
  actor: Actor,
  input: UpdateFreelancerProfile,
): Promise<{ section: FreelancerProfileSection; profileCompletion: number }> {
  assertCanEditOwnAccount(actor);
  assertFreelancer(actor);
  await connectDB();
  const set = await sectionSet(actor.id, input);
  const profileCompletion = await withTransaction(async (session) => {
    await applyFreelancerProfileSet(actor, set, session);
    return recomputeProfileCompletion(actor.id, session);
  });
  return { section: input.section, profileCompletion };
}
