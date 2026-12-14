import "server-only";
import type { Types } from "mongoose";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import { NotFoundError } from "@/server/errors";
import { ClientProfileModel } from "@/server/models/client-profile";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { DEFAULT_NOTIFICATION_PREFS, UserModel } from "@/server/models/user";
import { getCategoryById, getSkillsByIds, listCategories, listSkills } from "@/server/services/taxonomy";
import type {
  ClientProfileDTO,
  FreelancerProfileDTO,
  NamedRef,
  NotificationPrefsDTO,
  ProfileUserDTO,
  TaxonomyOptionsDTO,
} from "./types";

/**
 * Reads for the profile, settings and onboarding screens (F3). They take the
 * viewer (or its id) so they also work during a support view, and never
 * write anything.
 */

export async function getProfileUser(viewer: Pick<Viewer, "id">): Promise<ProfileUserDTO> {
  if (!isObjectIdString(viewer.id)) throw new NotFoundError("Account not found.");
  await connectDB();
  const user = await UserModel.findById(toObjectId(viewer.id))
    .select({ fullName: 1, username: 1, email: 1, emailVerified: 1, avatar: 1, role: 1, status: 1, isDemo: 1, profileCompletion: 1 })
    .lean();
  if (!user) throw new NotFoundError("Account not found.");
  return {
    id: user._id.toHexString(),
    fullName: user.fullName,
    username: user.username ?? null,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    avatarUrl: user.avatar ?? null,
    role: user.role ?? null,
    status: user.status,
    isDemo: Boolean(user.isDemo),
    profileCompletion: user.profileCompletion ?? 0,
  };
}

export async function getNotificationPrefs(viewer: Pick<Viewer, "id">): Promise<NotificationPrefsDTO> {
  await connectDB();
  const user = await UserModel.findById(toObjectId(viewer.id)).select({ notificationPrefs: 1 }).lean();
  const prefs = user?.notificationPrefs;
  return {
    emailMessages: prefs?.emailMessages ?? DEFAULT_NOTIFICATION_PREFS.emailMessages,
    emailProposals: prefs?.emailProposals ?? DEFAULT_NOTIFICATION_PREFS.emailProposals,
    emailContracts: prefs?.emailContracts ?? DEFAULT_NOTIFICATION_PREFS.emailContracts,
    emailMarketing: prefs?.emailMarketing ?? DEFAULT_NOTIFICATION_PREFS.emailMarketing,
  };
}

async function namedCategory(id: Types.ObjectId | null | undefined): Promise<NamedRef | null> {
  if (!id) return null;
  const category = await getCategoryById(id.toHexString());
  return category ? { id: category.id, name: category.name } : null;
}

async function namedCategories(ids: readonly Types.ObjectId[] | undefined): Promise<NamedRef[]> {
  const refs = await Promise.all((ids ?? []).map((id) => namedCategory(id)));
  return refs.filter((ref): ref is NamedRef => ref !== null);
}

async function namedSkills(ids: readonly Types.ObjectId[] | undefined): Promise<NamedRef[]> {
  const skills = await getSkillsByIds((ids ?? []).map((id) => id.toHexString()));
  return skills.map((skill) => ({ id: skill.id, name: skill.name }));
}

export async function getFreelancerProfile(userId: string): Promise<FreelancerProfileDTO> {
  await connectDB();
  const profile = isObjectIdString(userId) ? await FreelancerProfileModel.findOne({ user: toObjectId(userId) }).lean() : null;
  const [primaryCategory, skills] = await Promise.all([namedCategory(profile?.primaryCategory), namedSkills(profile?.skills)]);
  return {
    exists: Boolean(profile),
    headline: profile?.headline ?? "",
    bio: profile?.bio ?? "",
    hourlyRate: profile?.hourlyRate ?? 0,
    primaryCategory,
    skills,
    experienceLevel: profile?.experienceLevel ?? null,
    yearsExperience: profile?.yearsExperience ?? 0,
    location: { country: profile?.location?.country ?? "", city: profile?.location?.city ?? null },
    languages: (profile?.languages ?? []).map((language) => ({ name: language.name, proficiency: language.proficiency })),
    availability: profile?.availability ?? "AVAILABLE",
    education: (profile?.education ?? []).map((entry) => ({
      school: entry.school,
      degree: entry.degree ?? null,
      from: entry.from ?? null,
      to: entry.to ?? null,
    })),
    certifications: (profile?.certifications ?? []).map((entry) => ({
      name: entry.name,
      issuer: entry.issuer ?? null,
      year: entry.year ?? null,
    })),
    links: {
      website: profile?.links?.website ?? null,
      github: profile?.links?.github ?? null,
      linkedin: profile?.links?.linkedin ?? null,
      portfolio: profile?.links?.portfolio ?? null,
    },
    visibility: profile?.visibility ?? "PUBLIC",
    ratingAvg: profile?.ratingAvg ?? 0,
    ratingCount: profile?.ratingCount ?? 0,
    jobsCompleted: profile?.jobsCompleted ?? 0,
  };
}

export async function getClientProfile(userId: string): Promise<ClientProfileDTO> {
  await connectDB();
  const profile = isObjectIdString(userId) ? await ClientProfileModel.findOne({ user: toObjectId(userId) }).lean() : null;
  const preferences = profile?.hiringPreferences;
  const budget = preferences?.typicalBudget;
  return {
    exists: Boolean(profile),
    companyName: profile?.companyName ?? "",
    companySize: profile?.companySize ?? "SOLO",
    industry: profile?.industry ?? null,
    website: profile?.website ?? null,
    description: profile?.description ?? null,
    location: { country: profile?.location?.country ?? "", city: profile?.location?.city ?? null },
    logoUrl: profile?.logo ?? null,
    hiringPreferences: {
      categories: await namedCategories(preferences?.categories),
      typicalBudget: budget ? { minMinor: budget.minMinor, maxMinor: budget.maxMinor } : null,
      preferredExperience: preferences?.preferredExperience ?? null,
    },
    ratingAvg: profile?.ratingAvg ?? 0,
    ratingCount: profile?.ratingCount ?? 0,
    jobsPosted: profile?.jobsPosted ?? 0,
    hires: profile?.hires ?? 0,
  };
}

/**
 * Categories and skills for the profile forms: the active ones, plus the
 * ones already saved (so a retired skill still shows its name).
 */
export async function getTaxonomyOptions(saved: { categories?: NamedRef[]; skills?: NamedRef[] } = {}): Promise<TaxonomyOptionsDTO> {
  const [categories, skills] = await Promise.all([listCategories(), listSkills()]);
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  const categoryOptions = categories.map((category) => ({ value: category.id, label: category.name }));
  for (const category of saved.categories ?? []) {
    if (!categoryNames.has(category.id)) categoryOptions.push({ value: category.id, label: category.name });
  }
  const skillOptions = skills.map((skill) => ({ value: skill.id, label: skill.name, group: categoryNames.get(skill.categoryId) }));
  const listed = new Set(skillOptions.map((skill) => skill.value));
  for (const skill of saved.skills ?? []) {
    if (!listed.has(skill.id)) skillOptions.push({ value: skill.id, label: skill.name, group: undefined });
  }
  return { categories: categoryOptions, skills: skillOptions };
}
