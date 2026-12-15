"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type FieldValues, type UseFormReset } from "react-hook-form";
import type { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { MoneyField, RadioGroupField, SelectField, TextareaField, TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { ComboboxField } from "@/components/forms/picker-fields";
import { SkillPickerField } from "@/components/forms/skill-picker";
import { SubmitButton } from "@/components/forms/submit-button";
import { CertificationsField, EducationField, LanguagesField } from "@/components/profile/list-fields";
import { AVAILABILITY_LABELS, AVAILABILITY_STATUSES, EXPERIENCE_LEVEL_LABELS, EXPERIENCE_LEVELS } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { rupeesInputFromMinor, type ActionErrorTarget } from "@/lib/forms";
import {
  BIO_MIN,
  COUNTRIES,
  freelancerAboutSchema,
  freelancerCertificationsSchema,
  freelancerEducationSchema,
  freelancerExperienceSchema,
  freelancerLanguagesSchema,
  freelancerLinksSchema,
  freelancerSkillsSchema,
  freelancerVisibilitySchema,
  HEADLINE_MIN,
  type UpdateFreelancerProfileInput,
} from "@/lib/validation/profile";
import { updateFreelancerProfileAction } from "@/server/actions/profile";
import type { FreelancerProfileDTO, TaxonomyOptionsDTO } from "@/server/services/profile/types";

/**
 * The freelancer profile editor (/dashboard/profile): one form per section,
 * each saved on its own with `updateFreelancerProfileAction`.
 */

const FP = LIMITS.freelancerProfile;
const COUNTRY_OPTIONS = COUNTRIES.map((country) => ({ value: country, label: country }));
const EXPERIENCE_OPTIONS = EXPERIENCE_LEVELS.map((level) => ({ value: level, label: EXPERIENCE_LEVEL_LABELS[level] }));
const AVAILABILITY_OPTIONS = AVAILABILITY_STATUSES.map((status) => ({ value: status, label: AVAILABILITY_LABELS[status] }));
const VISIBILITY_OPTIONS = [
  {
    value: "PUBLIC",
    label: "Public",
    description: "Members can find you in search and open your profile. Your card can also appear in the preview on FORGE's home page, which anyone can see.",
  },
  { value: "PRIVATE", label: "Private", description: "Hidden from freelancer search and the home page, and your profile page shows as private." },
];

/** Saves one section; on success the form's current values become its new baseline. */
function useSaveSection<T extends FieldValues>(form: ActionErrorTarget<T> & { reset: UseFormReset<T> }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const save = (input: UpdateFreelancerProfileInput) =>
    startTransition(async () => {
      const result = await updateFreelancerProfileAction(input);
      if (handleActionResult(result, { form })) {
        form.reset(form.getValues());
        router.refresh();
      }
    });
  return { save, isPending };
}

function SaveRow({ pending, dirty, label = "Save" }: { pending: boolean; dirty: boolean; label?: string }) {
  return (
    <div className="flex justify-end">
      <SubmitButton pending={pending} pendingLabel="Saving" disabled={!dirty}>
        {label}
      </SubmitButton>
    </div>
  );
}

export function AboutSectionForm({ profile }: { profile: FreelancerProfileDTO }) {
  const form = useForm<z.input<typeof freelancerAboutSchema>, unknown, z.output<typeof freelancerAboutSchema>>({
    resolver: zodResolver(freelancerAboutSchema),
    defaultValues: {
      section: "about",
      headline: profile.headline,
      bio: profile.bio,
      country: profile.location.country,
      city: profile.location.city ?? "",
    },
  });
  const { save, isPending } = useSaveSection(form);
  return (
    <form onSubmit={form.handleSubmit(() => save(form.getValues()))} noValidate className="space-y-4">
      <TextField
        control={form.control}
        name="headline"
        label="Headline"
        maxLength={FP.headlineMax}
        showCount
        description={`One line about what you do, at least ${HEADLINE_MIN} characters.`}
      />
      <TextareaField control={form.control} name="bio" label="Bio" rows={7} minLength={BIO_MIN} maxLength={FP.bioMax} />
      <div className="grid gap-4 sm:grid-cols-2">
        <ComboboxField control={form.control} name="country" label="Country" options={COUNTRY_OPTIONS} searchPlaceholder="Search countries" />
        <TextField control={form.control} name="city" label="City" optional maxLength={LIMITS.location.cityMax} autoComplete="address-level2" />
      </div>
      <FormRootError control={form.control} />
      <SaveRow pending={isPending} dirty={form.formState.isDirty} />
    </form>
  );
}

export function SkillsSectionForm({ profile, taxonomy }: { profile: FreelancerProfileDTO; taxonomy: TaxonomyOptionsDTO }) {
  const form = useForm<z.input<typeof freelancerSkillsSchema>, unknown, z.output<typeof freelancerSkillsSchema>>({
    resolver: zodResolver(freelancerSkillsSchema),
    defaultValues: {
      section: "skills",
      primaryCategoryId: profile.primaryCategory?.id ?? "",
      skillIds: profile.skills.map((skill) => skill.id),
      hourlyRate: profile.hourlyRate > 0 ? rupeesInputFromMinor(profile.hourlyRate) : "",
      availability: profile.availability,
    },
  });
  const { save, isPending } = useSaveSection(form);
  return (
    <form onSubmit={form.handleSubmit(() => save(form.getValues()))} noValidate className="space-y-4">
      <ComboboxField
        control={form.control}
        name="primaryCategoryId"
        label="Main category"
        options={taxonomy.categories}
        placeholder="Choose a category"
        searchPlaceholder="Search categories"
      />
      <SkillPickerField control={form.control} name="skillIds" label="Skills" options={taxonomy.skills} max={FP.skillsMax} />
      <div className="grid gap-4 sm:grid-cols-2">
        <MoneyField control={form.control} name="hourlyRate" label="Hourly rate" per="hour" description="In rupees." />
        <SelectField control={form.control} name="availability" label="Availability" options={AVAILABILITY_OPTIONS} />
      </div>
      <FormRootError control={form.control} />
      <SaveRow pending={isPending} dirty={form.formState.isDirty} />
    </form>
  );
}

export function ExperienceSectionForm({ profile }: { profile: FreelancerProfileDTO }) {
  const form = useForm<z.input<typeof freelancerExperienceSchema>, unknown, z.output<typeof freelancerExperienceSchema>>({
    resolver: zodResolver(freelancerExperienceSchema),
    defaultValues: {
      section: "experience",
      ...(profile.experienceLevel ? { experienceLevel: profile.experienceLevel } : {}),
      yearsExperience: String(profile.yearsExperience),
    },
  });
  const { save, isPending } = useSaveSection(form);
  return (
    <form onSubmit={form.handleSubmit(() => save(form.getValues()))} noValidate className="space-y-4">
      <RadioGroupField control={form.control} name="experienceLevel" label="Experience level" options={EXPERIENCE_OPTIONS} orientation="horizontal" />
      <TextField control={form.control} name="yearsExperience" label="Years of experience" inputMode="numeric" maxLength={2} className="sm:max-w-48" />
      <FormRootError control={form.control} />
      <SaveRow pending={isPending} dirty={form.formState.isDirty} />
    </form>
  );
}

export function EducationSectionForm({ profile }: { profile: FreelancerProfileDTO }) {
  const form = useForm<z.input<typeof freelancerEducationSchema>, unknown, z.output<typeof freelancerEducationSchema>>({
    resolver: zodResolver(freelancerEducationSchema),
    defaultValues: {
      section: "education",
      education: profile.education.map((entry) => ({
        school: entry.school,
        degree: entry.degree ?? "",
        from: entry.from === null ? "" : String(entry.from),
        to: entry.to === null ? "" : String(entry.to),
      })),
    },
  });
  const { save, isPending } = useSaveSection(form);
  return (
    <form onSubmit={form.handleSubmit(() => save(form.getValues()))} noValidate className="space-y-4">
      <EducationField control={form.control} name="education" label="Education" optional />
      <FormRootError control={form.control} />
      <SaveRow pending={isPending} dirty={form.formState.isDirty} />
    </form>
  );
}

export function CertificationsSectionForm({ profile }: { profile: FreelancerProfileDTO }) {
  const form = useForm<z.input<typeof freelancerCertificationsSchema>, unknown, z.output<typeof freelancerCertificationsSchema>>({
    resolver: zodResolver(freelancerCertificationsSchema),
    defaultValues: {
      section: "certifications",
      certifications: profile.certifications.map((entry) => ({
        name: entry.name,
        issuer: entry.issuer ?? "",
        year: entry.year === null ? "" : String(entry.year),
      })),
    },
  });
  const { save, isPending } = useSaveSection(form);
  return (
    <form onSubmit={form.handleSubmit(() => save(form.getValues()))} noValidate className="space-y-4">
      <CertificationsField control={form.control} name="certifications" label="Certifications" optional />
      <FormRootError control={form.control} />
      <SaveRow pending={isPending} dirty={form.formState.isDirty} />
    </form>
  );
}

export function LanguagesSectionForm({ profile }: { profile: FreelancerProfileDTO }) {
  const form = useForm<z.input<typeof freelancerLanguagesSchema>, unknown, z.output<typeof freelancerLanguagesSchema>>({
    resolver: zodResolver(freelancerLanguagesSchema),
    defaultValues: { section: "languages", languages: profile.languages },
  });
  const { save, isPending } = useSaveSection(form);
  return (
    <form onSubmit={form.handleSubmit(() => save(form.getValues()))} noValidate className="space-y-4">
      <LanguagesField control={form.control} name="languages" label="Languages" description="At least one, with how well you speak it." />
      <FormRootError control={form.control} />
      <SaveRow pending={isPending} dirty={form.formState.isDirty} />
    </form>
  );
}

export function LinksSectionForm({ profile }: { profile: FreelancerProfileDTO }) {
  const form = useForm<z.input<typeof freelancerLinksSchema>, unknown, z.output<typeof freelancerLinksSchema>>({
    resolver: zodResolver(freelancerLinksSchema),
    defaultValues: {
      section: "links",
      links: {
        website: profile.links.website ?? "",
        github: profile.links.github ?? "",
        linkedin: profile.links.linkedin ?? "",
        portfolio: profile.links.portfolio ?? "",
      },
    },
  });
  const { save, isPending } = useSaveSection(form);
  return (
    <form onSubmit={form.handleSubmit(() => save(form.getValues()))} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField control={form.control} name="links.website" label="Website" optional type="url" inputMode="url" placeholder="https://" />
        <TextField control={form.control} name="links.portfolio" label="Portfolio site" optional type="url" inputMode="url" placeholder="https://" />
        <TextField control={form.control} name="links.github" label="GitHub" optional type="url" inputMode="url" placeholder="https://github.com/" />
        <TextField
          control={form.control}
          name="links.linkedin"
          label="LinkedIn"
          optional
          type="url"
          inputMode="url"
          placeholder="https://www.linkedin.com/in/"
        />
      </div>
      <FormRootError control={form.control} />
      <SaveRow pending={isPending} dirty={form.formState.isDirty} />
    </form>
  );
}

export function VisibilitySectionForm({ profile }: { profile: FreelancerProfileDTO }) {
  const form = useForm<z.input<typeof freelancerVisibilitySchema>, unknown, z.output<typeof freelancerVisibilitySchema>>({
    resolver: zodResolver(freelancerVisibilitySchema),
    defaultValues: { section: "visibility", visibility: profile.visibility },
  });
  const { save, isPending } = useSaveSection(form);
  return (
    <form onSubmit={form.handleSubmit(() => save(form.getValues()))} noValidate className="space-y-4">
      <RadioGroupField control={form.control} name="visibility" label="Who can see your profile" options={VISIBILITY_OPTIONS} variant="cards" />
      <FormRootError control={form.control} />
      <SaveRow pending={isPending} dirty={form.formState.isDirty} />
    </form>
  );
}
