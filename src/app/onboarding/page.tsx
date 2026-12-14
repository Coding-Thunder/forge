import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";
import type * as React from "react";
import { LightbulbIcon } from "lucide-react";
import { toRoute } from "@/components/layout/nav";
import { BasicInfoStep } from "@/components/onboarding/basic-info-step";
import { CompanyStep, HiringPreferencesStep } from "@/components/onboarding/company-step";
import { FreelancerDetailsStep } from "@/components/onboarding/freelancer-details-step";
import { MembershipStep } from "@/components/onboarding/membership-step";
import { OnboardingStepper } from "@/components/onboarding/onboarding-stepper";
import { PictureStep } from "@/components/onboarding/picture-step";
import { PortfolioStep } from "@/components/onboarding/portfolio-step";
import { ReviewStep } from "@/components/onboarding/review-step";
import { RoleStep } from "@/components/onboarding/role-step";
import { WelcomeStep } from "@/components/onboarding/welcome-step";
import { CompletionChecklist, type ChecklistEntry } from "@/components/profile/completion-checklist";
import { PageHeader } from "@/components/shared/page-header";
import { firstSearchParam } from "@/lib/validation/common";
import { onboardingStepPath, type OnboardingRole } from "@/lib/validation/onboarding";
import { cn } from "@/lib/utils";
import { homePathForRole } from "@/server/auth/redirects";
import { requireViewer, type Viewer } from "@/server/auth/viewer";
import { getMembershipStepData, getOnboardingState, type OnboardingPageState } from "@/server/services/onboarding/state";
import { listOwnPortfolio } from "@/server/services/portfolio/service";
import { getProfileChecklist, type ProfileChecklist } from "@/server/services/profile/completion";
import { getClientProfile, getFreelancerProfile, getProfileUser, getTaxonomyOptions } from "@/server/services/profile/read";

export const metadata: Metadata = {
  title: "Set up your account",
  robots: { index: false, follow: false },
};

/** The wizard step where each checklist item is filled in (null: after setup). */
const ITEM_STEPS: Record<string, number | null> = {
  avatar: 6,
  headline: 4,
  bio: 4,
  skills: 4,
  hourlyRate: 4,
  languages: 3,
  portfolio: 7,
  education: null,
  logo: 6,
  companyName: 5,
  description: 5,
  websiteOrIndustry: 5,
  hiringPreferences: 7,
};

/** Checklist links inside the wizard: only to steps already reached, and to /verify-email for the address. */
function wizardChecklist(checklist: ProfileChecklist, saved: number): ChecklistEntry[] {
  return checklist.items.map((item) => {
    if (item.key === "emailVerified") return { ...item, href: toRoute("/verify-email") };
    const step = ITEM_STEPS[item.key] ?? null;
    return { ...item, href: step !== null && step <= saved ? toRoute(onboardingStepPath(step)) : null };
  });
}

function roleParam(value: string | undefined): OnboardingRole | null {
  const role = value?.trim().toUpperCase();
  return role === "FREELANCER" || role === "CLIENT" ? role : null;
}

function WhyThisMatters({ text }: { text: string }) {
  return (
    <p className="mb-6 flex gap-2.5 rounded-lg bg-muted/60 px-3 py-2.5 text-sm text-muted-foreground">
      <LightbulbIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
      <span>
        <span className="font-medium text-foreground">Why this matters: </span>
        {text}
      </span>
    </p>
  );
}

async function StepBody({
  viewer,
  state,
  backHref,
  preselectedRole,
  checklist,
}: {
  viewer: Viewer;
  state: OnboardingPageState;
  backHref: Route | null;
  preselectedRole: OnboardingRole | null;
  checklist: ProfileChecklist | null;
}): Promise<React.ReactElement> {
  const role = state.role;
  if (state.current === 2 || !role) return <RoleStep currentRole={role} preselected={preselectedRole} />;

  switch (state.current) {
    case 3: {
      const [user, freelancer, client] = await Promise.all([
        getProfileUser(viewer),
        role === "FREELANCER" ? getFreelancerProfile(viewer.id) : Promise.resolve(null),
        role === "CLIENT" ? getClientProfile(viewer.id) : Promise.resolve(null),
      ]);
      const location = freelancer?.location ?? client?.location ?? { country: "India", city: null };
      return (
        <BasicInfoStep
          role={role}
          backHref={backHref}
          defaults={{
            fullName: user.fullName,
            username: user.username ?? "",
            country: location.country,
            city: location.city ?? "",
            languages: freelancer?.languages ?? [],
          }}
        />
      );
    }
    case 4: {
      const profile = await getFreelancerProfile(viewer.id);
      const taxonomy = await getTaxonomyOptions({
        categories: profile.primaryCategory ? [profile.primaryCategory] : [],
        skills: profile.skills,
      });
      return <FreelancerDetailsStep profile={profile} taxonomy={taxonomy} backHref={backHref} />;
    }
    case 5:
      return <CompanyStep profile={await getClientProfile(viewer.id)} backHref={backHref} />;
    case 6: {
      const [user, client] = await Promise.all([getProfileUser(viewer), role === "CLIENT" ? getClientProfile(viewer.id) : Promise.resolve(null)]);
      return (
        <PictureStep
          role={role}
          name={user.fullName}
          userId={user.id}
          avatarUrl={user.avatarUrl}
          logoUrl={client?.logoUrl ?? null}
          companyName={client?.companyName ?? ""}
          backHref={backHref}
        />
      );
    }
    case 7: {
      if (role === "FREELANCER") {
        const [portfolio, taxonomy] = await Promise.all([listOwnPortfolio(viewer), getTaxonomyOptions()]);
        return <PortfolioStep portfolio={portfolio} taxonomy={taxonomy} backHref={backHref} />;
      }
      const profile = await getClientProfile(viewer.id);
      const taxonomy = await getTaxonomyOptions({ categories: profile.hiringPreferences.categories });
      return <HiringPreferencesStep profile={profile} categories={taxonomy.categories} backHref={backHref} />;
    }
    case 8: {
      const [user, freelancer, client, portfolio] = await Promise.all([
        getProfileUser(viewer),
        role === "FREELANCER" ? getFreelancerProfile(viewer.id) : Promise.resolve(null),
        role === "CLIENT" ? getClientProfile(viewer.id) : Promise.resolve(null),
        role === "FREELANCER" ? listOwnPortfolio(viewer) : Promise.resolve(null),
      ]);
      return (
        <ReviewStep
          role={role}
          user={user}
          freelancer={freelancer}
          client={client}
          portfolioCount={portfolio?.total ?? 0}
          percent={checklist?.percent ?? user.profileCompletion}
          backHref={backHref}
        />
      );
    }
    case 9:
      return (
        <MembershipStep
          role={role}
          email={viewer.email}
          emailVerified={viewer.emailVerified}
          membership={viewer.membership}
          data={await getMembershipStepData()}
          readOnly={Boolean(viewer.supportView)}
          backHref={backHref}
        />
      );
    default:
      return <WelcomeStep role={role} periodEnd={viewer.membership.periodEnd} />;
  }
}

/**
 * The setup wizard (§24 `/onboarding`, F3): one step at a time, saved after
 * every step and resumable. `?step=N` reopens a step already reached, never
 * one beyond the saved step. Membership-exempt; onboarding may be incomplete.
 */
export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  const viewer = await requireViewer({ allowIncompleteOnboarding: true, membership: "exempt" });
  // Finished accounts go to their home page, which asks for membership itself
  // when needed: this exempt page never sends anyone to /membership (§18).
  if (viewer.onboardingComplete) redirect(homePathForRole(viewer.role));
  const params = await searchParams;
  const state = getOnboardingState(viewer, firstSearchParam(params.step));
  const backHref = state.previousStep !== null && state.previousStep >= 2 ? toRoute(onboardingStepPath(state.previousStep)) : null;
  const showChecklist = state.role !== null && state.current >= 3 && state.current <= 8;
  const checklist = state.role !== null && state.current >= 3 ? await getProfileChecklist(viewer.id) : null;

  return (
    <>
      <PageHeader eyebrow={`Step ${state.position} of ${state.total}`} title={state.def.title} description={state.def.description} />
      <OnboardingStepper steps={state.steps} />
      <div className={cn("mt-6 grid gap-6", showChecklist && "lg:grid-cols-[minmax(0,1fr)_15rem]")}>
        <section aria-label={`${state.def.title} form`} className="min-w-0 rounded-xl border bg-card p-4 shadow-2xs sm:p-6">
          <WhyThisMatters text={state.def.why} />
          <StepBody
            viewer={viewer}
            state={state}
            backHref={backHref}
            preselectedRole={roleParam(firstSearchParam(params.role))}
            checklist={checklist}
          />
        </section>
        {showChecklist && checklist ? (
          <aside className="lg:sticky lg:top-6 lg:self-start">
            <CompletionChecklist
              percent={checklist.percent}
              items={wizardChecklist(checklist, state.saved)}
              description="Each item adds to what other members see on your profile."
            />
          </aside>
        ) : null}
      </div>
    </>
  );
}
