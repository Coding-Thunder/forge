"use client";

import { useTransition } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { ComboboxField } from "@/components/forms/picker-fields";
import { SubmitButton } from "@/components/forms/submit-button";
import { StepFooter } from "@/components/onboarding/step-controls";
import { LanguagesField } from "@/components/profile/list-fields";
import { UsernameField } from "@/components/profile/username-field";
import type { LanguageProficiency } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { basicInfoSchema, freelancerBasicInfoSchema, type BasicInfo, type BasicInfoInput, type OnboardingRole } from "@/lib/validation/onboarding";
import { COUNTRIES } from "@/lib/validation/profile";
import { saveBasicInfoAction } from "@/server/actions/onboarding";

const COUNTRY_OPTIONS = COUNTRIES.map((country) => ({ value: country, label: country }));

export interface BasicInfoDefaults {
  fullName: string;
  username: string;
  country: string;
  city: string;
  languages: { name: string; proficiency: LanguageProficiency }[];
}

/** Step 3: name, username, location and (freelancers) languages. */
export function BasicInfoStep({ role, defaults, backHref }: { role: OnboardingRole; defaults: BasicInfoDefaults; backHref: Route | null }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const isFreelancer = role === "FREELANCER";
  const form = useForm<BasicInfoInput, unknown, BasicInfo>({
    resolver: zodResolver(isFreelancer ? freelancerBasicInfoSchema : basicInfoSchema),
    defaultValues: {
      ...defaults,
      languages: isFreelancer && defaults.languages.length === 0 ? [{ name: "English" }] : defaults.languages,
    },
  });

  const onValid = () =>
    startTransition(async () => {
      const values = form.getValues();
      const result = await saveBasicInfoAction(isFreelancer ? values : { ...values, languages: [] });
      if (handleActionResult(result, { form, success: false })) {
        router.push(result.data.redirectTo);
        router.refresh();
      }
    });

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField control={form.control} name="fullName" label="Full name" autoComplete="name" maxLength={LIMITS.personName.max} />
        <UsernameField control={form.control} name="username" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <ComboboxField
          control={form.control}
          name="country"
          label="Country"
          options={COUNTRY_OPTIONS}
          placeholder="Choose your country"
          searchPlaceholder="Search countries"
          emptyText="No country matches."
        />
        <TextField control={form.control} name="city" label="City" optional autoComplete="address-level2" maxLength={LIMITS.location.cityMax} />
      </div>
      {isFreelancer ? (
        <LanguagesField
          control={form.control}
          name="languages"
          label="Languages you work in"
          description="Clients filter by language. Add at least one, with how well you speak it."
        />
      ) : null}
      <FormRootError control={form.control} />
      <StepFooter backHref={backHref}>
        <SubmitButton pending={isPending} pendingLabel="Saving">
          Continue
        </SubmitButton>
      </StepFooter>
    </form>
  );
}
