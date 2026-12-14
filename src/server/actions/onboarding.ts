"use server";

import { revalidatePath } from "next/cache";
import {
  basicInfoSchema,
  chooseRoleSchema,
  completeOnboardingSchema,
  confirmStepSchema,
  freelancerDetailsSchema,
  pictureStepSchema,
  skipStepSchema,
} from "@/lib/validation/onboarding";
import { companyDetailsSchema, hiringPreferencesSchema } from "@/lib/validation/profile";
import {
  chooseRole,
  completeOnboarding,
  completePortfolioStep,
  confirmMembershipStep,
  confirmReview,
  saveBasicInfo,
  saveCompanyDetails,
  saveFreelancerDetails,
  saveHiringPreferencesStep,
  savePicture,
  skipStep,
} from "@/server/services/onboarding/service";
import { createAction } from "./_lib/action";

/**
 * Onboarding wizard actions (F3). All are membership-exempt and allow
 * incomplete onboarding (§18); each service checks the step order and the
 * role. Every action returns `{ redirectTo }` for the next step.
 */

const STEP_RATE_LIMIT = { limit: 60, windowSec: 600 };

function refreshWizard(): void {
  revalidatePath("/onboarding");
}

export const chooseRoleAction = createAction({
  name: "onboarding.choose_role",
  schema: chooseRoleSchema,
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: STEP_RATE_LIMIT,
  handler: async (input, { actor }) => {
    const result = await chooseRole(actor, input);
    refreshWizard();
    return result;
  },
});

export const saveBasicInfoAction = createAction({
  name: "onboarding.save_basic_info",
  schema: basicInfoSchema,
  roles: ["FREELANCER", "CLIENT"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: STEP_RATE_LIMIT,
  handler: async (input, { actor }) => {
    const result = await saveBasicInfo(actor, input);
    refreshWizard();
    return result;
  },
});

export const saveFreelancerDetailsAction = createAction({
  name: "onboarding.save_freelancer_details",
  schema: freelancerDetailsSchema,
  roles: ["FREELANCER"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: STEP_RATE_LIMIT,
  handler: async (input, { actor }) => {
    const result = await saveFreelancerDetails(actor, input);
    refreshWizard();
    return result;
  },
});

export const saveCompanyDetailsAction = createAction({
  name: "onboarding.save_company_details",
  schema: companyDetailsSchema,
  roles: ["CLIENT"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: STEP_RATE_LIMIT,
  handler: async (input, { actor }) => {
    const result = await saveCompanyDetails(actor, input);
    refreshWizard();
    return result;
  },
});

export const savePictureAction = createAction({
  name: "onboarding.save_picture",
  schema: pictureStepSchema,
  roles: ["FREELANCER", "CLIENT"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: STEP_RATE_LIMIT,
  handler: async (input, { actor }) => {
    const result = await savePicture(actor, input);
    refreshWizard();
    return result;
  },
});

export const skipStepAction = createAction({
  name: "onboarding.skip_step",
  schema: skipStepSchema,
  roles: ["FREELANCER", "CLIENT"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: STEP_RATE_LIMIT,
  handler: async (input, { actor }) => {
    const result = await skipStep(actor, input);
    refreshWizard();
    return result;
  },
});

export const completePortfolioStepAction = createAction({
  name: "onboarding.complete_portfolio",
  schema: confirmStepSchema,
  roles: ["FREELANCER"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: STEP_RATE_LIMIT,
  handler: async (_input, { actor }) => {
    const result = await completePortfolioStep(actor);
    refreshWizard();
    return result;
  },
});

export const saveHiringPreferencesStepAction = createAction({
  name: "onboarding.save_hiring_preferences",
  schema: hiringPreferencesSchema,
  roles: ["CLIENT"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: STEP_RATE_LIMIT,
  handler: async (input, { actor }) => {
    const result = await saveHiringPreferencesStep(actor, input);
    refreshWizard();
    return result;
  },
});

export const confirmReviewAction = createAction({
  name: "onboarding.confirm_review",
  schema: confirmStepSchema,
  roles: ["FREELANCER", "CLIENT"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: STEP_RATE_LIMIT,
  handler: async (_input, { actor }) => {
    const result = await confirmReview(actor);
    refreshWizard();
    return result;
  },
});

export const confirmMembershipStepAction = createAction({
  name: "onboarding.confirm_membership",
  schema: confirmStepSchema,
  roles: ["FREELANCER", "CLIENT"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: STEP_RATE_LIMIT,
  handler: async (_input, { actor }) => {
    const result = await confirmMembershipStep(actor);
    refreshWizard();
    return result;
  },
});

export const completeOnboardingAction = createAction({
  name: "onboarding.complete",
  schema: completeOnboardingSchema,
  roles: ["FREELANCER", "CLIENT"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: STEP_RATE_LIMIT,
  handler: async (input, { actor }) => {
    const result = await completeOnboarding(actor, input);
    // The shells and every guard read the finished onboarding.
    revalidatePath("/", "layout");
    return result;
  },
});
