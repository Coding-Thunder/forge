import "server-only";
import type { Route } from "next";
import type { ClientSession, Types } from "mongoose";
import { absoluteUrl } from "@/lib/env";
import {
  destinationPath,
  isOnboardingRole,
  MEMBERSHIP_STEP,
  nextOnboardingStep,
  onboardingStepPath,
  WELCOME_STEP,
  type BasicInfo,
  type FreelancerDetails,
  type OnboardingDestination,
  type OnboardingRole,
} from "@/lib/validation/onboarding";
import type { CompanyDetails, HiringPreferences } from "@/lib/validation/profile";
import { recordAudit } from "@/server/audit";
import { asRoute } from "@/server/auth/redirects";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { emailTemplates, queueEmail } from "@/server/email";
import { ConflictError, ForbiddenError, MembershipRequiredError, NotFoundError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { UserModel } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { applyClientProfileSet, companyDetailsSet, hiringPreferencesSet } from "@/server/services/profile/client";
import { recomputeProfileCompletion } from "@/server/services/profile/completion";
import { applyFreelancerProfileSet, freelancerDetailsSet } from "@/server/services/profile/freelancer";
import { applyAvatar, applyCompanyLogo, ownedPicture } from "@/server/services/profile/pictures";
import { ensureClientProfile, ensureFreelancerProfile } from "@/server/services/profile/shared";
import { assertUsernameFree, withUsernameConflictAsValidation } from "@/server/services/profile/username";

/**
 * Onboarding step actions (F3). Each step checks that the person is on or
 * past it (`user.onboarding.step`, which only moves forward) and has the
 * right role, saves its data and moves the saved step to the next step for
 * the role. Step 9 completes only with membership access; step 10 finishes
 * onboarding (completedAt, profile completion, welcome email and a SYSTEM
 * notification).
 */

export interface StepResult {
  /** The saved step afterwards. */
  savedStep: number;
  redirectTo: Route;
}

interface OnboardingUser {
  _id: Types.ObjectId;
  role?: string | null;
  fullName: string;
  email: string;
  isDemo?: boolean;
  onboarding?: { step?: number; completedAt?: Date | null };
}

const ALREADY_SET_UP = "Your account is already set up. Change your details in your profile and settings.";

async function loadUser(actor: Pick<Actor, "id">): Promise<OnboardingUser> {
  await connectDB();
  const user = await UserModel.findById(toObjectId(actor.id))
    .select({ role: 1, fullName: 1, email: 1, isDemo: 1, onboarding: 1 })
    .lean<OnboardingUser>();
  if (!user) throw new NotFoundError("Account not found.");
  return user;
}

function savedStepOf(user: OnboardingUser): number {
  return Math.max(user.onboarding?.step ?? 2, 2);
}

function roleOf(user: OnboardingUser): OnboardingRole {
  if (!isOnboardingRole(user.role)) throw new ConflictError("Choose your account type first.");
  return user.role;
}

/** The person must be on or past `step`, with a role the step applies to. */
function assertStepOpen(user: OnboardingUser, step: number, only?: OnboardingRole): OnboardingRole {
  if (user.onboarding?.completedAt) throw new ConflictError(ALREADY_SET_UP);
  const role = roleOf(user);
  if (only && role !== only) {
    throw new ForbiddenError(only === "FREELANCER" ? "This step is for freelancer accounts." : "This step is for client accounts.");
  }
  if (savedStepOf(user) < step) throw new ConflictError("Finish the earlier steps first.");
  return role;
}

/** Moves the saved step forward to `nextStep` (never back). */
async function advance(user: OnboardingUser, nextStep: number, session: ClientSession | null): Promise<void> {
  await UserModel.updateOne(
    { _id: user._id, "onboarding.completedAt": { $in: [null] } },
    { $max: { "onboarding.step": nextStep } },
    { session: session ?? undefined },
  );
}

function result(user: OnboardingUser, nextStep: number): StepResult {
  return { savedStep: Math.max(savedStepOf(user), nextStep), redirectTo: asRoute(onboardingStepPath(nextStep)) };
}

/** Saves a step's data and advances in one transaction, then recomputes the completion. */
async function completeStep(
  actor: Actor,
  user: OnboardingUser,
  step: number,
  role: OnboardingRole,
  write: (session: ClientSession | null) => Promise<void>,
): Promise<StepResult> {
  const nextStep = nextOnboardingStep(step, role);
  await withTransaction(async (session) => {
    await write(session);
    await advance(user, nextStep, session);
    await recomputeProfileCompletion(actor.id, session);
  });
  return result(user, nextStep);
}

// Step 2 ----------------------------------------------------------------------------

/**
 * Sets the account type once (FREELANCER or CLIENT; the schema refuses admin
 * roles) and creates the empty profile. Choosing the same type again is a
 * no-op; a different one is refused.
 */
export async function chooseRole(actor: Actor, input: { role: OnboardingRole }): Promise<StepResult> {
  if (actor.role === "ADMIN" || actor.role === "SUPER_ADMIN") throw new ForbiddenError("Staff accounts do not go through onboarding.");
  const user = await loadUser(actor);
  if (user.onboarding?.completedAt) throw new ConflictError(ALREADY_SET_UP);
  if (user.role && user.role !== input.role) {
    throw new ConflictError("Your account type is already set and can't be changed. Contact support if it is wrong.");
  }
  const nextStep = nextOnboardingStep(2, input.role);
  const isDemo = Boolean(user.isDemo);

  await withTransaction(async (session) => {
    if (!user.role) {
      const updated = await UserModel.findOneAndUpdate(
        { _id: user._id, role: null },
        { $set: { role: input.role } },
        { session, returnDocument: "after" },
      ).lean<OnboardingUser>();
      if (!updated) {
        const current = await UserModel.findById(user._id).select({ role: 1 }).session(session).lean<OnboardingUser>();
        if (current?.role !== input.role) throw new ConflictError("Your account type was set a moment ago. Refresh the page.");
      } else {
        await recordAudit({
          actor: { id: actor.id, role: input.role },
          action: "onboarding.role_selected",
          targetType: "user",
          targetId: actor.id,
          targetUserId: actor.id,
          metadata: { role: input.role },
          session,
        });
      }
    }
    if (input.role === "FREELANCER") await ensureFreelancerProfile(actor.id, isDemo, session);
    else await ensureClientProfile(actor.id, isDemo, session);
    await advance(user, nextStep, session);
    await recomputeProfileCompletion(actor.id, session);
  });
  return result(user, nextStep);
}

// Step 3 ----------------------------------------------------------------------------

/** Name, username, location and (freelancers) languages. */
export async function saveBasicInfo(actor: Actor, input: BasicInfo): Promise<StepResult> {
  const user = await loadUser(actor);
  const role = assertStepOpen(user, 3);
  if (role === "FREELANCER" && input.languages.length === 0) {
    throw new ValidationError(undefined, { languages: ["Add at least one language."] });
  }
  const location = { "location.country": input.country, "location.city": input.city };
  return withUsernameConflictAsValidation(() =>
    completeStep(actor, user, 3, role, async (session) => {
      await assertUsernameFree(actor.id, input.username, session);
      await UserModel.updateOne(
        { _id: user._id },
        { $set: { fullName: input.fullName, username: input.username } },
        { runValidators: true, session: session ?? undefined },
      );
      if (role === "FREELANCER") await applyFreelancerProfileSet(actor, { ...location, languages: input.languages }, session);
      else await applyClientProfileSet(actor, location, session);
    }),
  );
}

// Steps 4 and 5 -----------------------------------------------------------------------

/** Freelancers: headline, bio, category, skills, experience, rate and availability. */
export async function saveFreelancerDetails(actor: Actor, input: FreelancerDetails): Promise<StepResult> {
  const user = await loadUser(actor);
  const role = assertStepOpen(user, 4, "FREELANCER");
  const set = await freelancerDetailsSet(actor.id, input);
  return completeStep(actor, user, 4, role, (session) => applyFreelancerProfileSet(actor, set, session));
}

/** Clients: company name (or "Individual"), size, industry, website and description. */
export async function saveCompanyDetails(actor: Actor, input: CompanyDetails): Promise<StepResult> {
  const user = await loadUser(actor);
  const role = assertStepOpen(user, 5, "CLIENT");
  return completeStep(actor, user, 5, role, (session) => applyClientProfileSet(actor, companyDetailsSet(input), session));
}

// Step 6 --------------------------------------------------------------------------------

/** Freelancers: the avatar. Clients: the company logo and an optional avatar. Nothing given = skip. */
export async function savePicture(actor: Actor, input: { avatarFileId: string | null; logoFileId: string | null }): Promise<StepResult> {
  const user = await loadUser(actor);
  const role = assertStepOpen(user, 6);
  if (input.logoFileId && role !== "CLIENT") {
    throw new ValidationError(undefined, { logoFileId: ["Only client accounts have a company logo."] });
  }
  const [avatar, logo] = await Promise.all([
    ownedPicture(actor, input.avatarFileId, "AVATAR", "avatarFileId"),
    ownedPicture(actor, input.logoFileId, "COMPANY_LOGO", "logoFileId"),
  ]);
  return completeStep(actor, user, 6, role, async (session) => {
    if (avatar) await applyAvatar(actor, avatar, session);
    if (logo) await applyCompanyLogo(actor, logo, session);
  });
}

/** Steps 6 and 7 are optional. */
export async function skipStep(actor: Actor, input: { step: 6 | 7 }): Promise<StepResult> {
  const user = await loadUser(actor);
  const role = assertStepOpen(user, input.step);
  return completeStep(actor, user, input.step, role, async () => undefined);
}

// Step 7 --------------------------------------------------------------------------------

/** Freelancers: projects are saved one by one with the portfolio actions; this moves on. */
export async function completePortfolioStep(actor: Actor): Promise<StepResult> {
  const user = await loadUser(actor);
  const role = assertStepOpen(user, 7, "FREELANCER");
  return completeStep(actor, user, 7, role, async () => undefined);
}

/** Clients: hiring preferences. */
export async function saveHiringPreferencesStep(actor: Actor, input: HiringPreferences): Promise<StepResult> {
  const user = await loadUser(actor);
  const role = assertStepOpen(user, 7, "CLIENT");
  const set = await hiringPreferencesSet(actor.id, input);
  return completeStep(actor, user, 7, role, (session) => applyClientProfileSet(actor, set, session));
}

// Steps 8 and 9 ---------------------------------------------------------------------------

/** Step 8: the person has reviewed their profile. */
export async function confirmReview(actor: Actor): Promise<StepResult> {
  const user = await loadUser(actor);
  const role = assertStepOpen(user, 8);
  return completeStep(actor, user, 8, role, async () => undefined);
}

/** Step 9 completes only when the server sees membership access (§18). */
export async function confirmMembershipStep(actor: Actor): Promise<StepResult> {
  const user = await loadUser(actor);
  const role = assertStepOpen(user, MEMBERSHIP_STEP);
  if (!actor.membership.hasAccess) {
    throw new MembershipRequiredError("Your membership is not active yet. You can finish this step once it is active.");
  }
  return completeStep(actor, user, MEMBERSHIP_STEP, role, async () => undefined);
}

// Step 10 ------------------------------------------------------------------------------------

function profilePathFor(role: OnboardingRole): string {
  return role === "FREELANCER" ? "/dashboard/profile" : "/client/settings";
}

const READY_BODY: Record<OnboardingRole, string> = {
  FREELANCER: "Find work, add portfolio projects and keep your availability up to date from your dashboard.",
  CLIENT: "Post a job, browse freelancers and complete your company profile from your dashboard.",
};

/**
 * Finishes onboarding (after step 9, with membership access): sets
 * `onboarding.completedAt`, recomputes the profile completion, queues the
 * welcome email and a SYSTEM notification. Finishing again is harmless: it
 * only returns the destination.
 */
export async function completeOnboarding(actor: Actor, input: { destination: OnboardingDestination }): Promise<{ redirectTo: Route }> {
  const user = await loadUser(actor);
  const role = roleOf(user);
  const redirectTo = asRoute(destinationPath(input.destination, role));
  if (user.onboarding?.completedAt) return { redirectTo };
  if (savedStepOf(user) < WELCOME_STEP) throw new ConflictError("Finish the earlier steps first.");
  if (!actor.membership.hasAccess) {
    throw new MembershipRequiredError("Your membership is not active yet. You can finish setting up your account once it is active.");
  }

  const dashboard = destinationPath("DASHBOARD", role);
  const finished = await withTransaction(async (session) => {
    const updated = await UserModel.findOneAndUpdate(
      { _id: user._id, "onboarding.completedAt": { $in: [null] }, "onboarding.step": { $gte: WELCOME_STEP } },
      { $set: { "onboarding.completedAt": new Date(), "onboarding.step": WELCOME_STEP } },
      { session, returnDocument: "after" },
    ).lean<OnboardingUser>();
    if (!updated) return false;
    await recomputeProfileCompletion(actor.id, session);
    await notify({
      userId: actor.id,
      type: "SYSTEM",
      title: "Your FORGE account is ready",
      body: READY_BODY[role],
      link: dashboard,
      email: false,
      session,
    });
    const message = emailTemplates.accountReady({ name: user.fullName, url: absoluteUrl(profilePathFor(role)) });
    await queueEmail({ to: user.email, ...message, category: "ACCOUNT" }, session);
    await recordAudit({
      actor,
      action: "onboarding.completed",
      targetType: "user",
      targetId: actor.id,
      targetUserId: actor.id,
      metadata: { role },
      session,
    });
    return true;
  });
  if (finished) logger.info("onboarding.completed", { userId: actor.id, role });
  return { redirectTo };
}
