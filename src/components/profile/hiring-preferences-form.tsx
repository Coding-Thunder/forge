"use client";

import { useTransition } from "react";
import type * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { MoneyField, SelectField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { MultiSelectField } from "@/components/forms/picker-fields";
import { SubmitButton } from "@/components/forms/submit-button";
import { EXPERIENCE_LEVEL_LABELS, EXPERIENCE_LEVELS } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { rupeesInputFromMinor } from "@/lib/forms";
import { ANY_OPTION, hiringPreferencesSchema, type HiringPreferences, type HiringPreferencesInput } from "@/lib/validation/profile";
import { saveHiringPreferencesStepAction } from "@/server/actions/onboarding";
import { updateHiringPreferencesAction } from "@/server/actions/profile";
import type { ClientProfileDTO, SelectOptionDTO } from "@/server/services/profile/types";

const EXPERIENCE_OPTIONS = [
  { value: ANY_OPTION, label: "No preference" },
  ...EXPERIENCE_LEVELS.map((level) => ({ value: level, label: EXPERIENCE_LEVEL_LABELS[level] })),
];

function defaults(profile: ClientProfileDTO): HiringPreferencesInput {
  const preferences = profile.hiringPreferences;
  return {
    categoryIds: preferences.categories.map((category) => category.id),
    budgetMin: preferences.typicalBudget ? rupeesInputFromMinor(preferences.typicalBudget.minMinor) : "",
    budgetMax: preferences.typicalBudget ? rupeesInputFromMinor(preferences.typicalBudget.maxMinor) : "",
    preferredExperience: preferences.preferredExperience ?? ANY_OPTION,
  };
}

/** What the client usually hires for: categories, a typical budget range in rupees and the experience wanted. */
export function HiringPreferencesForm({
  profile,
  categories,
  mode,
  footer,
}: {
  profile: ClientProfileDTO;
  categories: SelectOptionDTO[];
  mode: "onboarding" | "settings";
  footer?: (submit: React.ReactNode) => React.ReactNode;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const form = useForm<HiringPreferencesInput, unknown, HiringPreferences>({
    resolver: zodResolver(hiringPreferencesSchema),
    defaultValues: defaults(profile),
  });

  const onValid = () =>
    startTransition(async () => {
      const values = form.getValues();
      if (mode === "onboarding") {
        const result = await saveHiringPreferencesStepAction(values);
        if (handleActionResult(result, { form, success: false })) {
          router.push(result.data.redirectTo);
          router.refresh();
        }
        return;
      }
      const result = await updateHiringPreferencesAction(values);
      if (handleActionResult(result, { form })) {
        form.reset(values);
        router.refresh();
      }
    });

  const submit = (
    <SubmitButton pending={isPending} pendingLabel="Saving" disabled={mode === "settings" && !form.formState.isDirty}>
      {mode === "onboarding" ? "Continue" : "Save preferences"}
    </SubmitButton>
  );

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-5">
      <MultiSelectField
        control={form.control}
        name="categoryIds"
        label="Categories you hire in"
        optional
        options={categories}
        max={LIMITS.clientProfile.preferredCategoriesMax}
        placeholder="Choose categories"
        searchPlaceholder="Search categories"
        emptyText="No categories match."
      />
      <fieldset className="space-y-2">
        <legend className="type-label">
          Typical budget per project <span className="font-normal text-muted-foreground">(optional)</span>
        </legend>
        <p className="type-caption text-muted-foreground">In rupees. Enter both amounts, or leave both empty.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <MoneyField control={form.control} name="budgetMin" label="From" placeholder="5,000" />
          <MoneyField control={form.control} name="budgetMax" label="Up to" placeholder="50,000" />
        </div>
      </fieldset>
      <SelectField control={form.control} name="preferredExperience" label="Experience you usually look for" options={EXPERIENCE_OPTIONS} />
      <FormRootError control={form.control} />
      {footer ? footer(submit) : <div className="flex justify-end">{submit}</div>}
    </form>
  );
}
