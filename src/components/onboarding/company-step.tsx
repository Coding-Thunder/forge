"use client";

import type { Route } from "next";
import { CompanyProfileForm } from "@/components/profile/company-profile-form";
import { HiringPreferencesForm } from "@/components/profile/hiring-preferences-form";
import { SkipStepButton, StepFooter } from "@/components/onboarding/step-controls";
import type { ClientProfileDTO, SelectOptionDTO } from "@/server/services/profile/types";

/** Step 5 (clients): company details. */
export function CompanyStep({ profile, backHref }: { profile: ClientProfileDTO; backHref: Route | null }) {
  return (
    <CompanyProfileForm profile={profile} mode="onboarding" footer={(submit) => <StepFooter backHref={backHref}>{submit}</StepFooter>} />
  );
}

/** Step 7 (clients): hiring preferences, or skip. */
export function HiringPreferencesStep({
  profile,
  categories,
  backHref,
}: {
  profile: ClientProfileDTO;
  categories: SelectOptionDTO[];
  backHref: Route | null;
}) {
  return (
    <HiringPreferencesForm
      profile={profile}
      categories={categories}
      mode="onboarding"
      footer={(submit) => (
        <StepFooter backHref={backHref}>
          <SkipStepButton step={7} />
          {submit}
        </StepFooter>
      )}
    />
  );
}
