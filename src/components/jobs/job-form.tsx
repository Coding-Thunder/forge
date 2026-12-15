"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch, type DefaultValues } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { RadioGroupField, MoneyField, SelectField, TextareaField, TextField } from "@/components/forms/fields";
import { FileUpload, type UploadedFile } from "@/components/forms/file-upload";
import { FormRootError } from "@/components/forms/form-root-error";
import { SkillPickerField } from "@/components/forms/skill-picker";
import { SubmitButton } from "@/components/forms/submit-button";
import { toRoute } from "@/components/layout/nav";
import { useViewer } from "@/components/layout/viewer-provider";
import { Section } from "@/components/shared/section";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import {
  BUDGET_TYPE_LABELS,
  ENGAGEMENT_TYPE_LABELS,
  ENGAGEMENT_TYPES,
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVELS,
  JOB_DURATION_LABELS,
  JOB_DURATIONS,
  type JobStatus,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { pluralize } from "@/lib/format";
import {
  JOB_ATTACHMENTS_MAX,
  JOB_BUDGET_LIMITS_TEXT,
  JOB_FREELANCERS_MAX,
  JOB_SKILLS_MAX,
  jobFormSchema,
  type JobFormInput,
  type JobFormValues,
} from "@/lib/validation/jobs";
import { createJobAction, updateJobAction } from "@/server/actions/jobs";
import type { JobFormOptionsDTO, OpenJobAllowanceDTO } from "@/server/services/jobs/types";
import type { FileRefDTO } from "@/server/storage";

type Intent = "draft" | "publish" | "save";

export interface JobFormProps {
  mode: "create" | "edit";
  /** Required in edit mode. */
  jobId?: string;
  /** The job's current status in edit mode. */
  status?: JobStatus;
  /** Form values (budgets as rupee text). Create mode leaves duration and engagement unset. */
  defaults: DefaultValues<JobFormInput>;
  attachments: FileRefDTO[];
  options: JobFormOptionsDTO;
  /** Freelancers have applied, so the budget type is fixed. */
  budgetTypeLocked: boolean;
  allowance: OpenJobAllowanceDTO;
  emailVerified: boolean;
}

const EXPERIENCE_DESCRIPTIONS = {
  ENTRY: "Newer freelancers, lower rates.",
  INTERMEDIATE: "Solid experience at a fair rate.",
  EXPERT: "Deep expertise for complex work.",
} as const;

/** Create and edit form for a job (sections: basics, skills, budget, scope, attachments, visibility). */
export function JobForm({
  mode,
  jobId,
  status,
  defaults,
  attachments,
  options,
  budgetTypeLocked,
  allowance,
  emailVerified,
}: JobFormProps) {
  const router = useRouter();
  const { viewer, readOnly } = useViewer();
  const sampleAccount = Boolean(viewer?.isDemo);
  const [files, setFiles] = useState<UploadedFile[]>(attachments);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [isPending, startTransition] = useTransition();
  const form = useForm<JobFormInput, unknown, JobFormValues>({
    resolver: zodResolver(jobFormSchema),
    defaultValues: defaults,
  });
  const budgetType = useWatch({ control: form.control, name: "budgetType" });

  const isDraft = mode === "create" || status === "DRAFT";
  const canPublish = allowance.canOpen && emailVerified && !sampleAccount;

  function setAttachments(next: UploadedFile[]) {
    setFiles(next);
    form.setValue(
      "attachmentIds",
      next.map((file) => file.file),
      { shouldDirty: true, shouldValidate: form.formState.isSubmitted },
    );
  }

  function submit(nextIntent: Intent) {
    return form.handleSubmit(() =>
      startTransition(async () => {
        setIntent(nextIntent);
        // The raw form values (rupee text) go to the action, which parses them with the same schema.
        const values = form.getValues();
        const publish = nextIntent === "publish";
        const result =
          mode === "create" || !jobId
            ? await createJobAction({ ...values, publish })
            : await updateJobAction({ ...values, jobId, publish });
        setIntent(null);
        if (handleActionResult(result, { form })) {
          router.push(toRoute(`/client/jobs/${result.data.jobId}`));
          router.refresh();
        }
      }),
    );
  }

  const categoryOptions = options.categories.map((category) => ({ value: category.id, label: category.name }));
  const skillOptions = options.skills.map((skill) => ({ value: skill.id, label: skill.name, group: skill.categoryName }));

  return (
    <form onSubmit={submit(isDraft ? (sampleAccount ? "draft" : "publish") : "save")} noValidate className="space-y-6">
      {sampleAccount ? (
        <Alert>
          <AlertTitle>This is a sample account</AlertTitle>
          <AlertDescription>
            Every visitor shares the sample accounts in FORGE&apos;s simulated marketplace, so they can save job drafts but can&apos;t publish them. Create your own
            account to post a job.
          </AlertDescription>
        </Alert>
      ) : isDraft && !allowance.canOpen ? (
        <Alert>
          <AlertTitle>You can save this job as a draft</AlertTitle>
          <AlertDescription>
            <p>
              {allowance.hasAccess
                ? `You have ${pluralize(allowance.openJobsCount, "open job")}, the most a member can have open at once. Close, pause or fill a job to publish this one.`
                : "Publishing jobs needs an active FORGE membership."}{" "}
              <Link href={toRoute("/client/payments")} className="font-medium text-foreground underline underline-offset-4">
                View your membership
              </Link>
            </p>
          </AlertDescription>
        </Alert>
      ) : null}
      {isDraft && !emailVerified && !sampleAccount ? (
        <Alert>
          <AlertTitle>Verify your email to publish</AlertTitle>
          <AlertDescription>You can save a draft now. Publishing needs a verified email address; the link is in the email we sent you.</AlertDescription>
        </Alert>
      ) : null}

      <Section variant="card" title="Basics" description="A clear title and description bring better proposals.">
        <FieldGroup className="gap-5">
          <TextField
            control={form.control}
            name="title"
            label="Job title"
            placeholder="Build a booking page for a yoga studio"
            maxLength={LIMITS.job.titleMax}
            showCount
          />
          <TextareaField
            control={form.control}
            name="description"
            label="Description"
            description="What needs doing, what already exists, and what a good result looks like."
            rows={8}
            minLength={LIMITS.job.descriptionMin}
            maxLength={LIMITS.job.descriptionMax}
          />
        </FieldGroup>
      </Section>

      <Section variant="card" title="Category and skills" description="Freelancers with these skills see the job first.">
        <FieldGroup className="gap-5">
          <SelectField control={form.control} name="categoryId" label="Category" options={categoryOptions} placeholder="Choose a category" />
          <SkillPickerField
            control={form.control}
            name="skillIds"
            label="Skills"
            description={`Choose 1 to ${JOB_SKILLS_MAX} skills.`}
            options={skillOptions}
            max={JOB_SKILLS_MAX}
          />
        </FieldGroup>
      </Section>

      <Section variant="card" title="Budget" description={`Amounts in rupees, from ${JOB_BUDGET_LIMITS_TEXT}.`}>
        <FieldGroup className="gap-5">
          {budgetTypeLocked ? (
            <div className="space-y-1">
              <p className="type-label">Budget type</p>
              <p className="text-sm text-foreground">{BUDGET_TYPE_LABELS[defaults.budgetType ?? "FIXED"]}</p>
              <p className="type-caption text-muted-foreground">Freelancers have already bid in this budget type, so it can&apos;t change.</p>
            </div>
          ) : (
            <RadioGroupField
              control={form.control}
              name="budgetType"
              label="Budget type"
              variant="cards"
              orientation="horizontal"
              options={[
                { value: "FIXED", label: BUDGET_TYPE_LABELS.FIXED, description: "One price for the whole job." },
                { value: "HOURLY", label: BUDGET_TYPE_LABELS.HOURLY, description: "Pay for the hours worked." },
              ]}
            />
          )}
          <div className="grid gap-5 sm:grid-cols-2">
            <MoneyField
              control={form.control}
              name="budgetMin"
              label={budgetType === "HOURLY" ? "Minimum hourly rate" : "Minimum budget"}
              per={budgetType === "HOURLY" ? "hour" : undefined}
            />
            <MoneyField
              control={form.control}
              name="budgetMax"
              label={budgetType === "HOURLY" ? "Maximum hourly rate" : "Maximum budget"}
              per={budgetType === "HOURLY" ? "hour" : undefined}
            />
          </div>
        </FieldGroup>
      </Section>

      <Section variant="card" title="Scope" description="Helps freelancers judge whether they are the right fit.">
        <FieldGroup className="gap-5">
          <RadioGroupField
            control={form.control}
            name="experienceLevel"
            label="Experience level"
            variant="cards"
            options={EXPERIENCE_LEVELS.map((level) => ({
              value: level,
              label: EXPERIENCE_LEVEL_LABELS[level],
              description: EXPERIENCE_DESCRIPTIONS[level],
            }))}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <SelectField
              control={form.control}
              name="duration"
              label="Expected duration"
              options={JOB_DURATIONS.map((duration) => ({ value: duration, label: JOB_DURATION_LABELS[duration] }))}
              placeholder="Choose a duration"
            />
            <SelectField
              control={form.control}
              name="engagement"
              label="Engagement"
              options={ENGAGEMENT_TYPES.map((engagement) => ({ value: engagement, label: ENGAGEMENT_TYPE_LABELS[engagement] }))}
              placeholder="Choose an engagement"
            />
          </div>
          <TextField
            control={form.control}
            name="freelancersNeeded"
            label="Freelancers needed"
            description={`The job is marked filled once you hire this many (1 to ${JOB_FREELANCERS_MAX}).`}
            type="number"
            inputMode="numeric"
            className="sm:max-w-48"
          />
        </FieldGroup>
      </Section>

      <Section variant="card" title="Attachments" description={`Briefs, mockups or examples. Up to ${JOB_ATTACHMENTS_MAX} files.`}>
        <FileUpload
          purpose="JOB_ATTACHMENT"
          maxFiles={JOB_ATTACHMENTS_MAX}
          value={files}
          disabled={readOnly}
          onUploaded={(file) => setAttachments([...files, file])}
          onRemove={(file) => setAttachments(files.filter((entry) => entry.file !== file.file))}
        />
      </Section>

      <Section variant="card" title="Visibility">
        <RadioGroupField
          control={form.control}
          name="visibility"
          label="Who can see this job"
          hideLabel
          variant="cards"
          orientation="horizontal"
          options={[
            { value: "PUBLIC", label: "Public", description: "Listed in search. Any member freelancer can send a proposal." },
            { value: "INVITE_ONLY", label: "Invite only", description: "Hidden from search. Only freelancers you invite can apply." },
          ]}
        />
      </Section>

      <FormRootError control={form.control} />
      <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-end">
        {isDraft ? (
          <>
            <Button type="button" variant="outline" disabled={isPending || readOnly} onClick={submit("draft")}>
              {intent === "draft" ? <Spinner data-icon="inline-start" aria-hidden /> : null}
              Save draft
            </Button>
            <SubmitButton pending={intent === "publish"} pendingLabel="Publishing" disabled={isPending || !canPublish}>
              Publish job
            </SubmitButton>
          </>
        ) : (
          <SubmitButton pending={intent === "save"} pendingLabel="Saving" disabled={isPending || sampleAccount}>
            Save changes
          </SubmitButton>
        )}
      </div>
    </form>
  );
}
