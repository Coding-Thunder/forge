"use server";

import { revalidatePath } from "next/cache";
import {
  hiringPreferencesSchema,
  pictureFileSchema,
  updateCompanyProfileSchema,
  updateFreelancerProfileSchema,
} from "@/lib/validation/profile";
import { updateCompanyProfile, updateHiringPreferences } from "@/server/services/profile/client";
import { updateFreelancerProfileSection } from "@/server/services/profile/freelancer";
import { updateAvatar, updateCompanyLogo } from "@/server/services/profile/pictures";
import { createAction } from "./_lib/action";

/**
 * Profile actions (F3): the freelancer profile editor, the client company
 * profile and the profile pictures. Membership-exempt (§18).
 */

const PROFILE_RATE_LIMIT = { limit: 60, windowSec: 600 };

export const updateFreelancerProfileAction = createAction({
  name: "profile.update_freelancer",
  schema: updateFreelancerProfileSchema,
  roles: ["FREELANCER"],
  membership: "exempt",
  rateLimit: PROFILE_RATE_LIMIT,
  successMessage: "Profile saved",
  handler: async (input, { actor }) => {
    const result = await updateFreelancerProfileSection(actor, input);
    revalidatePath("/dashboard/profile");
    return result;
  },
});

export const updateCompanyProfileAction = createAction({
  name: "profile.update_company",
  schema: updateCompanyProfileSchema,
  roles: ["CLIENT"],
  membership: "exempt",
  rateLimit: PROFILE_RATE_LIMIT,
  successMessage: "Company profile saved",
  handler: async (input, { actor }) => {
    const result = await updateCompanyProfile(actor, input);
    revalidatePath("/client/settings");
    return result;
  },
});

export const updateHiringPreferencesAction = createAction({
  name: "profile.update_hiring_preferences",
  schema: hiringPreferencesSchema,
  roles: ["CLIENT"],
  membership: "exempt",
  rateLimit: PROFILE_RATE_LIMIT,
  successMessage: "Hiring preferences saved",
  handler: async (input, { actor }) => {
    const result = await updateHiringPreferences(actor, input);
    revalidatePath("/client/settings");
    return result;
  },
});

export const updateAvatarAction = createAction({
  name: "profile.update_avatar",
  schema: pictureFileSchema,
  roles: ["FREELANCER", "CLIENT"],
  membership: "exempt",
  rateLimit: PROFILE_RATE_LIMIT,
  successMessage: (data: { avatarUrl: string | null }) => (data.avatarUrl ? "Profile photo updated" : "Profile photo removed"),
  handler: async (input, { actor }) => {
    const result = await updateAvatar(actor, input.fileId);
    // The avatar shows in the shells' user menu.
    revalidatePath("/", "layout");
    return result;
  },
});

export const updateCompanyLogoAction = createAction({
  name: "profile.update_logo",
  schema: pictureFileSchema,
  roles: ["CLIENT"],
  membership: "exempt",
  rateLimit: PROFILE_RATE_LIMIT,
  successMessage: (data: { logoUrl: string | null }) => (data.logoUrl ? "Logo updated" : "Logo removed"),
  handler: async (input, { actor }) => {
    const result = await updateCompanyLogo(actor, input.fileId);
    revalidatePath("/client/settings");
    return result;
  },
});
