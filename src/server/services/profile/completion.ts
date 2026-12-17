import "server-only";
import type { Route } from "next";
import type { ClientSession, Types } from "mongoose";
import type { Role } from "@/lib/domain/enums";
import { isEmailDeliveryEnabled } from "@/lib/env";
import { asRoute } from "@/server/auth/redirects";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import { ClientProfileModel } from "@/server/models/client-profile";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { UserModel } from "@/server/models/user";

/**
 * Profile completion (docs/ARCHITECTURE.md §22, owner F3).
 *
 * A weighted checklist per role; the weights of a role add up to 100, so the
 * percentage is the sum of the weights of the items that are done.
 * `recomputeProfileCompletion` stores the percentage on `user.profileCompletion`
 * (call it after every profile, portfolio, avatar or verification change);
 * `getProfileChecklist` computes the checklist live for display.
 *
 * Accounts without a CLIENT or FREELANCER role have nothing to complete (0%).
 */

export interface ProfileChecklistItem {
  key: string;
  label: string;
  done: boolean;
  href: Route;
}

export interface ProfileChecklist {
  percent: number;
  items: ProfileChecklistItem[];
}

export const BIO_COMPLETE_MIN_LENGTH = 200;
export const SKILLS_COMPLETE_MIN = 5;

export type FreelancerChecklistKey =
  | "avatar"
  | "headline"
  | "bio"
  | "skills"
  | "hourlyRate"
  | "languages"
  | "portfolio"
  | "education"
  | "emailVerified";

export type ClientChecklistKey = "logo" | "companyName" | "description" | "websiteOrIndustry" | "hiringPreferences" | "emailVerified";

export interface FreelancerCompletionInput {
  avatar: string | null;
  emailVerified: boolean;
  headline: string;
  bio: string;
  skillsCount: number;
  hourlyRate: number;
  languagesCount: number;
  portfolioCount: number;
  educationCount: number;
  certificationsCount: number;
}

export interface ClientCompletionInput {
  avatar: string | null;
  logo: string | null;
  emailVerified: boolean;
  companyName: string;
  description: string | null;
  website: string | null;
  industry: string | null;
  hiringPreferences: {
    categoriesCount: number;
    hasTypicalBudget: boolean;
    hasPreferredExperience: boolean;
  };
}

interface WeightedItem<K extends string> {
  key: K;
  label: string;
  weight: number;
  href: Route;
  done: boolean;
}

const filled = (value: string | null | undefined): boolean => typeof value === "string" && value.trim().length > 0;

/** The freelancer checklist with its weights (they add up to 100). */
export function freelancerChecklistItems(input: FreelancerCompletionInput): WeightedItem<FreelancerChecklistKey>[] {
  return [
    { key: "avatar", label: "Add a profile photo", weight: 10, href: asRoute("/dashboard/profile#photo"), done: filled(input.avatar) },
    { key: "headline", label: "Write a headline", weight: 10, href: asRoute("/dashboard/profile#about"), done: filled(input.headline) },
    {
      key: "bio",
      label: `Write a bio of at least ${BIO_COMPLETE_MIN_LENGTH} characters`,
      weight: 15,
      href: asRoute("/dashboard/profile#about"),
      done: input.bio.trim().length >= BIO_COMPLETE_MIN_LENGTH,
    },
    {
      key: "skills",
      label: `Add at least ${SKILLS_COMPLETE_MIN} skills`,
      weight: 15,
      href: asRoute("/dashboard/profile#skills"),
      done: input.skillsCount >= SKILLS_COMPLETE_MIN,
    },
    { key: "hourlyRate", label: "Set your hourly rate", weight: 10, href: asRoute("/dashboard/profile#skills"), done: input.hourlyRate > 0 },
    {
      key: "languages",
      label: "Add the languages you work in",
      weight: 5,
      href: asRoute("/dashboard/profile#languages"),
      done: input.languagesCount > 0,
    },
    { key: "portfolio", label: "Add a portfolio project", weight: 15, href: asRoute("/dashboard/portfolio"), done: input.portfolioCount > 0 },
    {
      key: "education",
      label: "Add education or a certification",
      weight: 10,
      href: asRoute("/dashboard/profile#education"),
      done: input.educationCount + input.certificationsCount > 0,
    },
    {
      key: "emailVerified",
      label: "Verify your email address",
      weight: 10,
      href: asRoute("/dashboard/settings#email"),
      done: input.emailVerified,
    },
  ];
}

/** The client checklist with its weights (they add up to 100). */
export function clientChecklistItems(input: ClientCompletionInput): WeightedItem<ClientChecklistKey>[] {
  const preferences = input.hiringPreferences;
  return [
    {
      key: "logo",
      label: "Add a company logo or a profile photo",
      weight: 15,
      href: asRoute("/client/settings#logo"),
      done: filled(input.logo) || filled(input.avatar),
    },
    { key: "companyName", label: "Add your company name", weight: 20, href: asRoute("/client/settings#company"), done: filled(input.companyName) },
    { key: "description", label: "Describe your company", weight: 20, href: asRoute("/client/settings#company"), done: filled(input.description) },
    {
      key: "websiteOrIndustry",
      label: "Add your website or industry",
      weight: 15,
      href: asRoute("/client/settings#company"),
      done: filled(input.website) || filled(input.industry),
    },
    {
      key: "hiringPreferences",
      label: "Set your hiring preferences",
      weight: 15,
      href: asRoute("/client/settings#hiring-preferences"),
      done: preferences.categoriesCount > 0 || preferences.hasTypicalBudget || preferences.hasPreferredExperience,
    },
    {
      key: "emailVerified",
      label: "Verify your email address",
      weight: 15,
      href: asRoute("/client/settings#email"),
      done: input.emailVerified,
    },
  ];
}

export interface ChecklistOptions {
  /**
   * False when FORGE sends no email (EMAIL_TRANSPORT=none, §19): the "verify
   * your email" item is left out, because nothing can complete it. Default true.
   */
  emailVerification?: boolean;
}

/** Percent of the item weights done. Both checklists weigh 100 in full, so leaving an item out rescales the rest. */
function toChecklist<K extends string>(all: WeightedItem<K>[], options: ChecklistOptions = {}): ProfileChecklist {
  const items = options.emailVerification === false ? all.filter((item) => item.key !== "emailVerified") : all;
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  const done = items.reduce((sum, item) => sum + (item.done ? item.weight : 0), 0);
  const percent = total > 0 ? (done / total) * 100 : 0;
  return {
    percent: Math.max(0, Math.min(100, Math.round(percent))),
    items: items.map(({ key, label, done: itemDone, href }) => ({ key, label, done: itemDone, href })),
  };
}

export function scoreFreelancerProfile(input: FreelancerCompletionInput, options?: ChecklistOptions): ProfileChecklist {
  return toChecklist(freelancerChecklistItems(input), options);
}

export function scoreClientProfile(input: ClientCompletionInput, options?: ChecklistOptions): ProfileChecklist {
  return toChecklist(clientChecklistItems(input), options);
}

const EMPTY_CHECKLIST: ProfileChecklist = { percent: 0, items: [] };

interface CompletionUser {
  _id: Types.ObjectId;
  role?: Role | null;
  avatar?: string | null;
  emailVerified?: boolean;
}

async function freelancerInput(user: CompletionUser, session: ClientSession | null): Promise<FreelancerCompletionInput> {
  const [profile, portfolioCount] = await Promise.all([
    FreelancerProfileModel.findOne({ user: user._id })
      .select({ headline: 1, bio: 1, skills: 1, hourlyRate: 1, languages: 1, education: 1, certifications: 1 })
      .session(session)
      .lean(),
    PortfolioProjectModel.countDocuments({ freelancer: user._id, deletedAt: null }).session(session),
  ]);
  return {
    avatar: user.avatar ?? null,
    emailVerified: Boolean(user.emailVerified),
    headline: profile?.headline ?? "",
    bio: profile?.bio ?? "",
    skillsCount: profile?.skills?.length ?? 0,
    hourlyRate: profile?.hourlyRate ?? 0,
    languagesCount: profile?.languages?.length ?? 0,
    portfolioCount,
    educationCount: profile?.education?.length ?? 0,
    certificationsCount: profile?.certifications?.length ?? 0,
  };
}

async function clientInput(user: CompletionUser, session: ClientSession | null): Promise<ClientCompletionInput> {
  const profile = await ClientProfileModel.findOne({ user: user._id })
    .select({ companyName: 1, description: 1, website: 1, industry: 1, logo: 1, hiringPreferences: 1 })
    .session(session)
    .lean();
  const preferences = profile?.hiringPreferences;
  return {
    avatar: user.avatar ?? null,
    logo: profile?.logo ?? null,
    emailVerified: Boolean(user.emailVerified),
    companyName: profile?.companyName ?? "",
    description: profile?.description ?? null,
    website: profile?.website ?? null,
    industry: profile?.industry ?? null,
    hiringPreferences: {
      categoriesCount: preferences?.categories?.length ?? 0,
      hasTypicalBudget: Boolean(preferences?.typicalBudget),
      hasPreferredExperience: Boolean(preferences?.preferredExperience),
    },
  };
}

async function checklistFor(user: CompletionUser, session: ClientSession | null): Promise<ProfileChecklist> {
  const options: ChecklistOptions = { emailVerification: isEmailDeliveryEnabled() };
  if (user.role === "FREELANCER") return scoreFreelancerProfile(await freelancerInput(user, session), options);
  if (user.role === "CLIENT") return scoreClientProfile(await clientInput(user, session), options);
  return EMPTY_CHECKLIST;
}

async function loadCompletionUser(userId: string, session: ClientSession | null): Promise<CompletionUser | null> {
  if (!isObjectIdString(userId)) return null;
  await connectDB();
  return UserModel.findById(toObjectId(userId))
    .select({ role: 1, avatar: 1, emailVerified: 1 })
    .session(session)
    .lean<CompletionUser>();
}

/** The live checklist for a user (0% and no items for accounts without a CLIENT or FREELANCER role). */
export async function getProfileChecklist(userId: string): Promise<ProfileChecklist> {
  const user = await loadCompletionUser(userId, null);
  return user ? checklistFor(user, null) : { ...EMPTY_CHECKLIST, items: [] };
}

/**
 * Recomputes the checklist and stores the percentage on `user.profileCompletion`.
 * Pass the transaction's `session` when called inside one, so the reads see its writes.
 * Returns the stored percentage (0 for unknown users).
 */
export async function recomputeProfileCompletion(userId: string, session: ClientSession | null = null): Promise<number> {
  const user = await loadCompletionUser(userId, session);
  if (!user) return 0;
  const { percent } = await checklistFor(user, session);
  await UserModel.updateOne({ _id: user._id }, { $set: { profileCompletion: percent } }, { session: session ?? undefined, timestamps: false });
  return percent;
}
