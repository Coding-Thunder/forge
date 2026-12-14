"use client";

import { useTransition } from "react";
import type * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { CheckboxField, SelectField, TextareaField, TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { ComboboxField } from "@/components/forms/picker-fields";
import { SubmitButton } from "@/components/forms/submit-button";
import { COMPANY_SIZE_LABELS, COMPANY_SIZES } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import {
  COUNTRIES,
  INDIVIDUAL_COMPANY_NAME,
  updateCompanyProfileSchema,
  type UpdateCompanyProfile,
  type UpdateCompanyProfileInput,
} from "@/lib/validation/profile";
import { saveCompanyDetailsAction } from "@/server/actions/onboarding";
import { updateCompanyProfileAction } from "@/server/actions/profile";
import type { ClientProfileDTO } from "@/server/services/profile/types";

const CP = LIMITS.clientProfile;
const SIZE_OPTIONS = COMPANY_SIZES.map((size) => ({ value: size, label: COMPANY_SIZE_LABELS[size] }));
const COUNTRY_OPTIONS = COUNTRIES.map((country) => ({ value: country, label: country }));

export function companyFormDefaults(profile: ClientProfileDTO): UpdateCompanyProfileInput {
  const individual = profile.exists && profile.companyName === INDIVIDUAL_COMPANY_NAME;
  return {
    isIndividual: individual,
    companyName: individual ? "" : profile.companyName,
    companySize: profile.companySize,
    industry: profile.industry ?? "",
    website: profile.website ?? "",
    description: profile.description ?? "",
    country: profile.location.country,
    city: profile.location.city ?? "",
  };
}

/**
 * The client's company details. `onboarding` (step 5) saves the company
 * fields and moves on; `settings` also edits the location and stays.
 */
export function CompanyProfileForm({
  profile,
  mode,
  footer,
  onSaved,
}: {
  profile: ClientProfileDTO;
  mode: "onboarding" | "settings";
  /** Onboarding: the step footer around the submit button. */
  footer?: (submit: React.ReactNode) => React.ReactNode;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const form = useForm<UpdateCompanyProfileInput, unknown, UpdateCompanyProfile>({
    resolver: zodResolver(updateCompanyProfileSchema),
    defaultValues: companyFormDefaults(profile),
  });
  const isIndividual = useWatch({ control: form.control, name: "isIndividual" });

  const onValid = () =>
    startTransition(async () => {
      const values = form.getValues();
      if (mode === "onboarding") {
        const result = await saveCompanyDetailsAction({
          isIndividual: values.isIndividual,
          companyName: values.companyName,
          companySize: values.companySize,
          industry: values.industry,
          website: values.website,
          description: values.description,
        });
        if (handleActionResult(result, { form, success: false })) {
          router.push(result.data.redirectTo);
          router.refresh();
        }
        return;
      }
      const result = await updateCompanyProfileAction(values);
      if (handleActionResult(result, { form })) {
        form.reset(values);
        onSaved?.();
        router.refresh();
      }
    });

  const submit = (
    <SubmitButton pending={isPending} pendingLabel="Saving" disabled={mode === "settings" && !form.formState.isDirty}>
      {mode === "onboarding" ? "Continue" : "Save company profile"}
    </SubmitButton>
  );

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-5">
      <CheckboxField
        control={form.control}
        name="isIndividual"
        label="I'm hiring as an individual"
        description={`Your profile shows "${INDIVIDUAL_COMPANY_NAME}" instead of a company name.`}
      />
      {isIndividual ? null : (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField control={form.control} name="companyName" label="Company name" autoComplete="organization" maxLength={CP.companyNameMax} />
          <SelectField control={form.control} name="companySize" label="Company size" options={SIZE_OPTIONS} />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField control={form.control} name="industry" label="Industry" optional maxLength={CP.industryMax} placeholder="Software, retail, healthcare" />
        <TextField control={form.control} name="website" label="Website" optional type="url" inputMode="url" placeholder="https://example.com" />
      </div>
      <TextareaField
        control={form.control}
        name="description"
        label={isIndividual ? "About you and what you hire for" : "About the company"}
        optional
        rows={4}
        maxLength={CP.descriptionMax}
        description="What you do and the kind of work you hire freelancers for."
      />
      {mode === "settings" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <ComboboxField control={form.control} name="country" label="Country" options={COUNTRY_OPTIONS} searchPlaceholder="Search countries" />
          <TextField control={form.control} name="city" label="City" optional autoComplete="address-level2" maxLength={LIMITS.location.cityMax} />
        </div>
      ) : null}
      <FormRootError control={form.control} />
      {footer ? footer(submit) : <div className="flex justify-end">{submit}</div>}
    </form>
  );
}
