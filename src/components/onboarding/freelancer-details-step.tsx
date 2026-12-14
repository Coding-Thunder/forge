"use client";

import { useTransition } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { MoneyField, RadioGroupField, SelectField, TextareaField, TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { ComboboxField } from "@/components/forms/picker-fields";
import { SkillPickerField } from "@/components/forms/skill-picker";
import { SubmitButton } from "@/components/forms/submit-button";
import { StepFooter } from "@/components/onboarding/step-controls";
import { AVAILABILITY_LABELS, AVAILABILITY_STATUSES, EXPERIENCE_LEVEL_LABELS, EXPERIENCE_LEVELS } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { rupeesInputFromMinor } from "@/lib/forms";
import { freelancerDetailsSchema, type FreelancerDetails, type FreelancerDetailsInput } from "@/lib/validation/onboarding";
import { BIO_MIN, HEADLINE_MIN, HOURLY_RATE_MAX_RUPEES, HOURLY_RATE_MIN_RUPEES } from "@/lib/validation/profile";
import { saveFreelancerDetailsAction } from "@/server/actions/onboarding";
import type { FreelancerProfileDTO, TaxonomyOptionsDTO } from "@/server/services/profile/types";

const FP = LIMITS.freelancerProfile;
const EXPERIENCE_OPTIONS = EXPERIENCE_LEVELS.map((level) => ({ value: level, label: EXPERIENCE_LEVEL_LABELS[level] }));
const AVAILABILITY_OPTIONS = AVAILABILITY_STATUSES.map((status) => ({ value: status, label: AVAILABILITY_LABELS[status] }));
const rupees = new Intl.NumberFormat("en-IN");

/** Step 4 (freelancers): what clients search and read first. */
export function FreelancerDetailsStep({
  profile,
  taxonomy,
  backHref,
}: {
  profile: FreelancerProfileDTO;
  taxonomy: TaxonomyOptionsDTO;
  backHref: Route | null;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const form = useForm<FreelancerDetailsInput, unknown, FreelancerDetails>({
    resolver: zodResolver(freelancerDetailsSchema),
    defaultValues: {
      headline: profile.headline,
      bio: profile.bio,
      primaryCategoryId: profile.primaryCategory?.id ?? "",
      skillIds: profile.skills.map((skill) => skill.id),
      ...(profile.experienceLevel ? { experienceLevel: profile.experienceLevel } : {}),
      yearsExperience: String(profile.yearsExperience),
      hourlyRate: profile.hourlyRate > 0 ? rupeesInputFromMinor(profile.hourlyRate) : "",
      availability: profile.availability,
    },
  });

  const onValid = () =>
    startTransition(async () => {
      const result = await saveFreelancerDetailsAction(form.getValues());
      if (handleActionResult(result, { form, success: false })) {
        router.push(result.data.redirectTo);
        router.refresh();
      }
    });

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-5">
      <TextField
        control={form.control}
        name="headline"
        label="Headline"
        maxLength={FP.headlineMax}
        showCount
        placeholder="Full-stack developer for early-stage product teams"
        description={`One line about what you do, at least ${HEADLINE_MIN} characters.`}
      />
      <TextareaField
        control={form.control}
        name="bio"
        label="Bio"
        rows={6}
        minLength={BIO_MIN}
        maxLength={FP.bioMax}
        description="Your experience, the work you enjoy and how you like to work with clients."
      />
      <ComboboxField
        control={form.control}
        name="primaryCategoryId"
        label="Main category"
        options={taxonomy.categories}
        placeholder="Choose a category"
        searchPlaceholder="Search categories"
        emptyText="No category matches."
      />
      <SkillPickerField
        control={form.control}
        name="skillIds"
        label="Skills"
        options={taxonomy.skills}
        max={FP.skillsMax}
        description={`Choose 1 to ${FP.skillsMax}. Clients find freelancers by skill.`}
      />
      <RadioGroupField
        control={form.control}
        name="experienceLevel"
        label="Experience level"
        options={EXPERIENCE_OPTIONS}
        orientation="horizontal"
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          control={form.control}
          name="yearsExperience"
          label="Years of experience"
          inputMode="numeric"
          maxLength={2}
          placeholder="0"
        />
        <MoneyField
          control={form.control}
          name="hourlyRate"
          label="Hourly rate"
          per="hour"
          placeholder="1,500"
          description={`In rupees, from ₹${rupees.format(HOURLY_RATE_MIN_RUPEES)} to ₹${rupees.format(HOURLY_RATE_MAX_RUPEES)}.`}
        />
      </div>
      <SelectField control={form.control} name="availability" label="Availability" options={AVAILABILITY_OPTIONS} />
      <FormRootError control={form.control} />
      <StepFooter backHref={backHref}>
        <SubmitButton pending={isPending} pendingLabel="Saving">
          Continue
        </SubmitButton>
      </StepFooter>
    </form>
  );
}
