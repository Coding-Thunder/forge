import { z } from "zod";
import { SELF_SERVICE_ROLES, type SelfServiceRole } from "@/lib/domain/enums";
import { objectIdSchema, usernameSchema } from "@/lib/validation/common";
import {
  availabilitySchema,
  bioSchema,
  citySchema,
  countrySchema,
  experienceLevelSchema,
  fullNameSchema,
  headlineSchema,
  hourlyRateSchema,
  languagesSchema,
  profileSkillIdsSchema,
  requiredIdSchema,
  yearsExperienceSchema,
} from "@/lib/validation/profile";

/**
 * The 10-step onboarding wizard (F3): the step machine and the schemas of
 * every step action. Isomorphic: the page, the forms and the services use the
 * same rules.
 *
 * Steps: 1 create account (done at sign-up), 2 account type, 3 basic
 * information, 4 freelancer details (freelancers only), 5 company details
 * (clients only), 6 picture, 7 portfolio (freelancers) or hiring preferences
 * (clients), 8 review, 9 membership, 10 welcome.
 *
 * `user.onboarding.step` is the step the person is on: every step before it
 * is complete. It only moves forward. A step can be opened again with
 * `?step=N` as long as N is not beyond the saved step.
 */

export const ONBOARDING_FIRST_STEP = 2;
export const ONBOARDING_LAST_STEP = 10;
export const MEMBERSHIP_STEP = 9;
export const WELCOME_STEP = 10;

export type OnboardingRole = SelfServiceRole;

export type OnboardingStepKey =
  | "account"
  | "role"
  | "basics"
  | "details"
  | "freelancer-details"
  | "company-details"
  | "picture"
  | "extras"
  | "portfolio"
  | "hiring-preferences"
  | "review"
  | "membership"
  | "welcome";

export interface OnboardingStepDef {
  step: number;
  key: OnboardingStepKey;
  title: string;
  /** One line for the stepper. */
  description: string;
  /** "Why this matters": what others see or use. */
  why: string;
}

const ACCOUNT: OnboardingStepDef = {
  step: 1,
  key: "account",
  title: "Create your account",
  description: "Your name, email and password.",
  why: "Your email is where receipts and account messages go.",
};

const ROLE: OnboardingStepDef = {
  step: 2,
  key: "role",
  title: "Account type",
  description: "Freelancer or client. It can't be changed later.",
  why: "Your account type decides what you can do: freelancers find work and send proposals, clients post jobs and hire.",
};

const REVIEW: OnboardingStepDef = {
  step: 8,
  key: "review",
  title: "Review",
  description: "Check your profile before you continue.",
  why: "This is what other members see. You can change any of it now, or later in your settings.",
};

const MEMBERSHIP: OnboardingStepDef = {
  step: 9,
  key: "membership",
  title: "Membership",
  description: "Choose monthly or annual billing.",
  why: "A membership is required to use the marketplace: jobs, profiles, proposals, hiring, messages and contracts.",
};

const WELCOME: OnboardingStepDef = {
  step: 10,
  key: "welcome",
  title: "Welcome",
  description: "Your account is ready.",
  why: "Start with one of these next steps.",
};

const STEPS_BY_ROLE: Record<OnboardingRole | "NONE", OnboardingStepDef[]> = {
  FREELANCER: [
    ACCOUNT,
    ROLE,
    {
      step: 3,
      key: "basics",
      title: "Basic information",
      description: "Your name, username, location and languages.",
      why: "Clients see your name, location and languages on your profile and your proposals.",
    },
    {
      step: 4,
      key: "freelancer-details",
      title: "Your work",
      description: "Headline, skills, experience and hourly rate.",
      why: "Clients search freelancers by skill, category, rate and availability, and read your headline first.",
    },
    {
      step: 6,
      key: "picture",
      title: "Profile photo",
      description: "A clear photo of you.",
      why: "Your photo appears on your profile and next to your name in search results and proposals.",
    },
    {
      step: 7,
      key: "portfolio",
      title: "Portfolio",
      description: "Up to three examples of your work.",
      why: "Clients look at past work before they invite or hire, and you can attach projects to proposals.",
    },
    REVIEW,
    MEMBERSHIP,
    WELCOME,
  ],
  CLIENT: [
    ACCOUNT,
    ROLE,
    {
      step: 3,
      key: "basics",
      title: "Basic information",
      description: "Your name, username and location.",
      why: "Freelancers see your name and location on your jobs, contracts and messages.",
    },
    {
      step: 5,
      key: "company-details",
      title: "Your company",
      description: "Company name, size, industry and website.",
      why: "Freelancers read about who they would work for before they send a proposal.",
    },
    {
      step: 6,
      key: "picture",
      title: "Logo and photo",
      description: "Your company logo and, if you like, a photo of you.",
      why: "A logo or photo helps freelancers recognise who they are talking to.",
    },
    {
      step: 7,
      key: "hiring-preferences",
      title: "Hiring preferences",
      description: "Categories, typical budget and experience you look for.",
      why: "Preferences complete your company profile. You can change them in your settings at any time.",
    },
    REVIEW,
    MEMBERSHIP,
    WELCOME,
  ],
  NONE: [
    ACCOUNT,
    ROLE,
    {
      step: 3,
      key: "basics",
      title: "Basic information",
      description: "Your name, username and location.",
      why: "Other members see your name and location.",
    },
    {
      step: 4,
      key: "details",
      title: "Profile details",
      description: "Your work or your company.",
      why: "Details help the right people find you.",
    },
    {
      step: 6,
      key: "picture",
      title: "Picture",
      description: "A photo or a logo.",
      why: "A picture helps people recognise you.",
    },
    {
      step: 7,
      key: "extras",
      title: "Portfolio or preferences",
      description: "Work samples or hiring preferences.",
      why: "These complete your profile.",
    },
    REVIEW,
    MEMBERSHIP,
    WELCOME,
  ],
};

export function isOnboardingRole(role: string | null | undefined): role is OnboardingRole {
  return role === "FREELANCER" || role === "CLIENT";
}

/** The steps a person goes through (9 of the 10: the other role's details step is skipped). */
export function onboardingStepsFor(role: string | null | undefined): OnboardingStepDef[] {
  return STEPS_BY_ROLE[isOnboardingRole(role) ? role : "NONE"];
}

export function onboardingStepDef(step: number, role: string | null | undefined): OnboardingStepDef | null {
  return onboardingStepsFor(role).find((def) => def.step === step) ?? null;
}

/** Whether a step applies to the role (4 is for freelancers, 5 for clients). */
export function isStepForRole(step: number, role: string | null | undefined): boolean {
  if (!Number.isInteger(step) || step < 1 || step > ONBOARDING_LAST_STEP) return false;
  if (step === 4) return role === "FREELANCER";
  if (step === 5) return role === "CLIENT";
  return true;
}

/** The step after `step` for the role (the other role's step is skipped automatically). */
export function nextOnboardingStep(step: number, role: string | null | undefined): number {
  let next = step + 1;
  while (next < ONBOARDING_LAST_STEP && !isStepForRole(next, role)) next += 1;
  return Math.min(next, ONBOARDING_LAST_STEP);
}

/** The step before `step` that can be revisited, or null on the first one. */
export function previousOnboardingStep(step: number, role: string | null | undefined): number | null {
  let previous = step - 1;
  while (previous >= ONBOARDING_FIRST_STEP && !isStepForRole(previous, role)) previous -= 1;
  return previous >= ONBOARDING_FIRST_STEP ? previous : null;
}

/**
 * The saved step as the wizard uses it: at least 2; 2 until a role is
 * chosen; moved past a step of the other role; and back on the membership
 * step while the person has no membership access (it is required to finish).
 */
export function effectiveSavedStep(input: { saved: number | null | undefined; role: string | null | undefined; hasAccess: boolean }): number {
  const raw = Number.isInteger(input.saved) ? Number(input.saved) : ONBOARDING_FIRST_STEP;
  let step = Math.min(Math.max(raw, ONBOARDING_FIRST_STEP), ONBOARDING_LAST_STEP);
  if (!isOnboardingRole(input.role)) return ONBOARDING_FIRST_STEP;
  while (step < ONBOARDING_LAST_STEP && !isStepForRole(step, input.role)) step += 1;
  if (step > MEMBERSHIP_STEP && !input.hasAccess) step = MEMBERSHIP_STEP;
  return step;
}

/**
 * The step to show for `?step=` (any value): a valid step for the role that
 * is not beyond the saved step; otherwise the saved step.
 */
export function resolveOnboardingStep(input: {
  requested: string | number | null | undefined;
  saved: number | null | undefined;
  role: string | null | undefined;
  hasAccess: boolean;
}): { saved: number; current: number } {
  const saved = effectiveSavedStep(input);
  const text = typeof input.requested === "number" ? String(input.requested) : (input.requested ?? "").trim();
  const requested = /^\d{1,2}$/.test(text) ? Number(text) : Number.NaN;
  const usable =
    Number.isInteger(requested) && requested >= ONBOARDING_FIRST_STEP && requested <= saved && isStepForRole(requested, input.role);
  return { saved, current: usable ? requested : saved };
}

/** `/onboarding?step=N` */
export function onboardingStepPath(step: number): `/onboarding?step=${number}` {
  return `/onboarding?step=${step}`;
}

export type OnboardingStepStatus = "complete" | "current" | "available" | "upcoming";

export interface OnboardingProgressStep extends OnboardingStepDef {
  status: OnboardingStepStatus;
  /** `/onboarding?step=N` for steps that can be opened (never step 1 or the current step). */
  path: string | null;
}

/**
 * The stepper's view of the wizard: steps before the saved one are complete,
 * the saved step is "available" when another one is open, later steps are
 * upcoming. Complete and available steps can be opened again (except step 1).
 */
export function buildOnboardingProgress(input: { role: string | null | undefined; saved: number; current: number }): {
  steps: OnboardingProgressStep[];
  /** 1-based position of the current step among the role's steps. */
  position: number;
  total: number;
} {
  const defs = onboardingStepsFor(input.role);
  const steps = defs.map((def): OnboardingProgressStep => {
    const status: OnboardingStepStatus =
      def.step === input.current ? "current" : def.step < input.saved ? "complete" : def.step === input.saved ? "available" : "upcoming";
    const openable = (status === "complete" || status === "available") && def.step >= ONBOARDING_FIRST_STEP;
    return { ...def, status, path: openable ? onboardingStepPath(def.step) : null };
  });
  const index = defs.findIndex((def) => def.step === input.current);
  return { steps, position: index === -1 ? 1 : index + 1, total: defs.length };
}

/**
 * What the membership step shows: ACTIVE (continue), VERIFY_EMAIL (checkout
 * stays disabled until the address is verified), PENDING (a payment is being
 * confirmed) or CHOOSE_PLAN.
 */
export type MembershipStepState = "ACTIVE" | "VERIFY_EMAIL" | "PENDING" | "CHOOSE_PLAN";

export function membershipStepState(input: { emailVerified: boolean; membership: { hasAccess: boolean; status: string } }): MembershipStepState {
  if (input.membership.hasAccess) return "ACTIVE";
  if (!input.emailVerified) return "VERIFY_EMAIL";
  if (input.membership.status === "PENDING") return "PENDING";
  return "CHOOSE_PLAN";
}

// Step schemas ------------------------------------------------------------------------

/** Step 2. Only FREELANCER or CLIENT: admin roles can never be chosen. */
export const chooseRoleSchema = z.object({
  role: z.enum(SELF_SERVICE_ROLES, { error: "Choose freelancer or client." }),
});
export type ChooseRoleInput = z.input<typeof chooseRoleSchema>;

/** Step 3. Languages are required for freelancers (checked by the service, which knows the role). */
export const basicInfoSchema = z.object({
  fullName: fullNameSchema,
  username: usernameSchema,
  country: countrySchema,
  city: citySchema,
  languages: languagesSchema,
});
export type BasicInfoInput = z.input<typeof basicInfoSchema>;
export type BasicInfo = z.output<typeof basicInfoSchema>;

/** Step 3 as the freelancer form validates it (at least one language). */
export const freelancerBasicInfoSchema = basicInfoSchema.extend({
  languages: languagesSchema.refine((languages) => languages.length > 0, "Add at least one language."),
});

/** Step 4 (freelancers). */
export const freelancerDetailsSchema = z.object({
  headline: headlineSchema,
  bio: bioSchema,
  primaryCategoryId: requiredIdSchema("Choose your main category."),
  skillIds: profileSkillIdsSchema,
  experienceLevel: experienceLevelSchema,
  yearsExperience: yearsExperienceSchema,
  hourlyRate: hourlyRateSchema,
  availability: availabilitySchema,
});
export type FreelancerDetailsInput = z.input<typeof freelancerDetailsSchema>;
export type FreelancerDetails = z.output<typeof freelancerDetailsSchema>;

/** Step 6. Both optional: the step can be skipped. Logos are for clients. */
export const pictureStepSchema = z.object({
  avatarFileId: objectIdSchema.nullish().transform((value) => value ?? null),
  logoFileId: objectIdSchema.nullish().transform((value) => value ?? null),
});
export type PictureStepInput = z.input<typeof pictureStepSchema>;

/** Steps without input: 7 (freelancers: the portfolio is saved project by project), 8 and 9. */
export const confirmStepSchema = z.object({});

/** Optional steps that can be skipped: 6 (picture) and 7 (portfolio or hiring preferences). */
export const SKIPPABLE_STEPS = [6, 7] as const;
export const skipStepSchema = z.object({
  step: z.union([z.literal(6), z.literal(7)], { error: "This step cannot be skipped." }),
});
export type SkipStepInput = z.input<typeof skipStepSchema>;

/** Where the welcome step sends the person after finishing. */
export const FREELANCER_DESTINATIONS = ["DASHBOARD", "FIND_WORK", "PORTFOLIO", "AVAILABILITY"] as const;
export const CLIENT_DESTINATIONS = ["DASHBOARD", "POST_JOB", "BROWSE_FREELANCERS", "COMPANY_PROFILE"] as const;
export const ONBOARDING_DESTINATIONS = ["DASHBOARD", "FIND_WORK", "PORTFOLIO", "AVAILABILITY", "POST_JOB", "BROWSE_FREELANCERS", "COMPANY_PROFILE"] as const;
export type OnboardingDestination = (typeof ONBOARDING_DESTINATIONS)[number];

const DESTINATION_PATHS: Record<OnboardingDestination, string> = {
  DASHBOARD: "",
  FIND_WORK: "/dashboard/jobs",
  PORTFOLIO: "/dashboard/portfolio",
  AVAILABILITY: "/dashboard/profile#skills",
  POST_JOB: "/client/jobs/create",
  BROWSE_FREELANCERS: "/freelancers",
  COMPANY_PROFILE: "/client/settings#company",
};

export function isDestinationForRole(destination: OnboardingDestination, role: OnboardingRole): boolean {
  const allowed: readonly OnboardingDestination[] = role === "FREELANCER" ? FREELANCER_DESTINATIONS : CLIENT_DESTINATIONS;
  return allowed.includes(destination);
}

/** The path a destination leads to for a role. */
export function destinationPath(destination: OnboardingDestination, role: OnboardingRole): string {
  if (destination === "DASHBOARD" || !isDestinationForRole(destination, role)) {
    return role === "FREELANCER" ? "/dashboard" : "/client/dashboard";
  }
  return DESTINATION_PATHS[destination];
}

/** Step 10. */
export const completeOnboardingSchema = z.object({
  destination: z.enum(ONBOARDING_DESTINATIONS).default("DASHBOARD"),
});
export type CompleteOnboardingInput = z.input<typeof completeOnboardingSchema>;
