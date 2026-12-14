"use client";

import { useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { FileUpload, type UploadedFile } from "@/components/forms/file-upload";
import { DateField, TextareaField, TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { ComboboxField } from "@/components/forms/picker-fields";
import { SkillPickerField } from "@/components/forms/skill-picker";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { LIMITS } from "@/lib/domain/limits";
import { toIstDateInputValue } from "@/lib/format";
import { createPortfolioProjectSchema, type PortfolioProjectInput, type PortfolioProjectValues } from "@/lib/validation/portfolio";
import { createPortfolioProjectAction, updatePortfolioProjectAction } from "@/server/actions/portfolio";
import type { PortfolioProjectDTO } from "@/server/services/portfolio/types";
import type { TaxonomyOptionsDTO } from "@/server/services/profile/types";

const P = LIMITS.portfolio;

function defaults(project: PortfolioProjectDTO | null): PortfolioProjectInput {
  return {
    title: project?.title ?? "",
    description: project?.description ?? "",
    categoryId: project?.category?.id ?? "",
    skillIds: project?.skills.map((skill) => skill.id) ?? [],
    imageFileIds: project?.images.map((image) => image.file) ?? [],
    link: project?.link ?? "",
    completedAt: project?.completedAt ? toIstDateInputValue(project.completedAt) : "",
  };
}

/**
 * Add or edit a portfolio project: title, description, category, skills, up
 * to 6 images (your own PORTFOLIO_IMAGE uploads), a link and the completion
 * date. Used on /dashboard/portfolio and in onboarding step 7.
 */
export function PortfolioProjectForm({
  project,
  taxonomy,
  onSaved,
  onCancel,
}: {
  project: PortfolioProjectDTO | null;
  taxonomy: TaxonomyOptionsDTO;
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [images, setImages] = useState<UploadedFile[]>(project?.images ?? []);
  const form = useForm<PortfolioProjectInput, unknown, PortfolioProjectValues>({
    resolver: zodResolver(createPortfolioProjectSchema),
    defaultValues: defaults(project),
  });

  const onValid = () =>
    startTransition(async () => {
      const values = form.getValues();
      const result = project ? await updatePortfolioProjectAction({ projectId: project.id, ...values }) : await createPortfolioProjectAction(values);
      if (handleActionResult(result, { form })) {
        if (!project) {
          form.reset(defaults(null));
          setImages([]);
        }
        onSaved();
      }
    });

  const imagesError = form.formState.errors.imageFileIds?.message;

  return (
    <form
      onSubmit={(event) => {
        // The uploaded images live in component state; copy their ids into the form before validating.
        form.setValue(
          "imageFileIds",
          images.map((image) => image.file),
        );
        return form.handleSubmit(onValid)(event);
      }}
      noValidate
      className="space-y-4"
    >
      <TextField control={form.control} name="title" label="Project title" maxLength={P.titleMax} placeholder="Inventory dashboard for a spice exporter" />
      <TextareaField
        control={form.control}
        name="description"
        label="What you did"
        optional
        rows={4}
        maxLength={P.descriptionMax}
        description="The problem, your part in it and the result."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <ComboboxField
          control={form.control}
          name="categoryId"
          label="Category"
          optional
          options={taxonomy.categories}
          placeholder="Choose a category"
          searchPlaceholder="Search categories"
          emptyText="No category matches."
        />
        <DateField control={form.control} name="completedAt" label="Completed on" optional max={toIstDateInputValue(new Date())} />
      </div>
      <SkillPickerField control={form.control} name="skillIds" label="Skills used" optional options={taxonomy.skills} max={P.skillsMax} />
      <div className="space-y-2">
        <p className="type-label">
          Images <span className="font-normal text-muted-foreground">(optional, up to {P.imagesMax})</span>
        </p>
        <FileUpload
          purpose="PORTFOLIO_IMAGE"
          maxFiles={P.imagesMax}
          value={images}
          onUploaded={(file) => setImages((current) => [...current, file])}
          onRemove={(file) => setImages((current) => current.filter((image) => image.file !== file.file))}
        />
        {imagesError ? (
          <p role="alert" className="type-caption text-destructive">
            {imagesError}
          </p>
        ) : null}
      </div>
      <TextField control={form.control} name="link" label="Link" optional type="url" inputMode="url" placeholder="https://example.com/case-study" />
      <FormRootError control={form.control} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <SubmitButton pending={isPending} pendingLabel="Saving">
          {project ? "Save project" : "Add project"}
        </SubmitButton>
      </div>
    </form>
  );
}
