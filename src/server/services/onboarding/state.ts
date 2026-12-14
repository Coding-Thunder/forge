import "server-only";
import {
  buildOnboardingProgress,
  isOnboardingRole,
  onboardingStepDef,
  onboardingStepsFor,
  previousOnboardingStep,
  resolveOnboardingStep,
  type OnboardingProgressStep,
  type OnboardingRole,
  type OnboardingStepDef,
} from "@/lib/validation/onboarding";
import type { Viewer } from "@/server/auth/viewer";
import { getPlatformSettings } from "@/server/services/settings";
import { hasDemoData } from "@/server/services/settings/demo";
import { listCategories } from "@/server/services/taxonomy";

/**
 * What the onboarding page needs to know (F3). Reads only: opening a step
 * never changes anything.
 */

export interface OnboardingPageState {
  role: OnboardingRole | null;
  /** The saved step as the wizard uses it (see `effectiveSavedStep`). */
  saved: number;
  /** The step shown. */
  current: number;
  def: OnboardingStepDef;
  steps: OnboardingProgressStep[];
  position: number;
  total: number;
  /** The step "Back" opens, or null on the first step. */
  previousStep: number | null;
}

export function getOnboardingState(
  viewer: Pick<Viewer, "role" | "onboardingStep" | "membership">,
  requested: string | undefined,
): OnboardingPageState {
  const role = isOnboardingRole(viewer.role) ? viewer.role : null;
  const { saved, current } = resolveOnboardingStep({
    requested,
    saved: viewer.onboardingStep,
    role,
    hasAccess: viewer.membership.hasAccess,
  });
  const progress = buildOnboardingProgress({ role, saved, current });
  const def = onboardingStepDef(current, role) ?? onboardingStepsFor(role)[1];
  if (!def) throw new Error("onboarding: no step definition");
  return {
    role,
    saved,
    current,
    def,
    steps: progress.steps,
    position: progress.position,
    total: progress.total,
    previousStep: previousOnboardingStep(current, role),
  };
}

export interface MembershipStepData {
  /** Paise. */
  monthly: number;
  introMonthly: number;
  introPeriods: number;
  annual: number;
  /** 12 × monthly − annual (paise), when positive. */
  annualSavings: number | null;
  freelancerProposalsPerMonth: number;
  clientOpenJobs: number;
  /** Demo mode is on and demo data exists: the step notes the sample listings (§17). */
  demoMode: boolean;
  /** Real taxonomy categories, as an illustration of the marketplace (no counts). */
  categories: { id: string; name: string; icon: string }[];
}

const PREVIEW_CATEGORIES = 8;

export async function getMembershipStepData(): Promise<MembershipStepData> {
  const [settings, categories, demoData] = await Promise.all([getPlatformSettings(), listCategories(), hasDemoData()]);
  const { pricing, plans, features } = settings;
  const savings = pricing.monthly * 12 - pricing.annual;
  return {
    monthly: pricing.monthly,
    introMonthly: pricing.introMonthly,
    introPeriods: pricing.introPeriods,
    annual: pricing.annual,
    annualSavings: savings > 0 ? savings : null,
    freelancerProposalsPerMonth: plans.member.freelancerProposalsPerMonth,
    clientOpenJobs: plans.member.clientOpenJobs,
    demoMode: features.demoMode && demoData,
    categories: categories.slice(0, PREVIEW_CATEGORIES).map((category) => ({ id: category.id, name: category.name, icon: category.icon })),
  };
}
