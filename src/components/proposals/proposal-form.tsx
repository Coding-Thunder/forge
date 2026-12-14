"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type DefaultValues } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { MoneyField, TextareaField, TextField } from "@/components/forms/fields";
import { FileUpload, type UploadedFile } from "@/components/forms/file-upload";
import { FormRootError } from "@/components/forms/form-root-error";
import { MultiSelectField } from "@/components/forms/picker-fields";
import { SubmitButton } from "@/components/forms/submit-button";
import { membershipHref, toRoute } from "@/components/layout/nav";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import type { BudgetType } from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import {
  PROPOSAL_ATTACHMENTS_MAX,
  PROPOSAL_COVER_LETTER_MAX,
  PROPOSAL_COVER_LETTER_MIN,
  PROPOSAL_DELIVERY_DAYS_MAX,
  PROPOSAL_PORTFOLIO_MAX,
  proposalFormSchema,
  type ProposalFormInput,
  type ProposalFormValues,
} from "@/lib/validation/proposals";
import { submitProposalAction, updateProposalAction } from "@/server/actions/proposals";
import type { PortfolioOptionDTO } from "@/server/services/proposals/types";
import type { FileRefDTO } from "@/server/storage";

export interface ProposalFormProps {
  mode: "submit" | "edit";
  jobId: string;
  /** The invitation this proposal answers (submit mode). */
  invitationId?: string | null;
  /** Required in edit mode. */
  proposalId?: string;
  budget: { type: BudgetType; min: number; max: number };
  defaults: DefaultValues<ProposalFormInput>;
  attachments: FileRefDTO[];
  portfolio: PortfolioOptionDTO[];
  /** Called after a successful edit (closes the dialog). */
  onDone?: () => void;
  onCancel?: () => void;
}

/** Cover letter, bid, delivery time, portfolio and attachments: the proposal a freelancer sends. */
export function ProposalForm({
  mode,
  jobId,
  invitationId = null,
  proposalId,
  budget,
  defaults,
  attachments,
  portfolio,
  onDone,
  onCancel,
}: ProposalFormProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { readOnly } = useViewer();
  const [files, setFiles] = useState<UploadedFile[]>(attachments);
  const [isPending, startTransition] = useTransition();
  const form = useForm<ProposalFormInput, unknown, ProposalFormValues>({
    resolver: zodResolver(proposalFormSchema),
    defaultValues: defaults,
  });
  const rootErrorType = form.formState.errors.root?.server?.type;
  const hourly = budget.type === "HOURLY";
  const budgetText = `${formatMoney(budget.min)} to ${formatMoney(budget.max)}${hourly ? " an hour" : ""}`;

  function setAttachments(next: UploadedFile[]) {
    setFiles(next);
    form.setValue(
      "attachmentIds",
      next.map((file) => file.file),
      { shouldDirty: true, shouldValidate: form.formState.isSubmitted },
    );
  }

  const onValid = () =>
    startTransition(async () => {
      // The raw form values (rupee text) go to the action, which parses them with the same schema.
      const values = form.getValues();
      if (mode === "edit" && proposalId) {
        const result = await updateProposalAction({ ...values, proposalId });
        if (handleActionResult(result, { form })) {
          onDone?.();
          router.refresh();
        }
        return;
      }
      const result = await submitProposalAction({ ...values, jobId, invitationId });
      if (handleActionResult(result, { form })) {
        router.push(toRoute(`/dashboard/applications/${result.data.proposalId}`));
        router.refresh();
      }
    });

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-6">
      <FieldGroup className="gap-5">
        <TextareaField
          control={form.control}
          name="coverLetter"
          label="Cover letter"
          description="Say how you would approach the work and why you are a good fit."
          rows={10}
          minLength={PROPOSAL_COVER_LETTER_MIN}
          maxLength={PROPOSAL_COVER_LETTER_MAX}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <MoneyField
            control={form.control}
            name="bidAmount"
            label={hourly ? "Your hourly rate" : "Your bid"}
            description={`The client's budget: ${budgetText}.`}
            per={hourly ? "hour" : undefined}
          />
          <TextField
            control={form.control}
            name="deliveryDays"
            label="Delivery time"
            description={`In days, up to ${PROPOSAL_DELIVERY_DAYS_MAX}.`}
            type="number"
            inputMode="numeric"
            suffix="days"
          />
        </div>
        {portfolio.length > 0 ? (
          <MultiSelectField
            control={form.control}
            name="portfolioRefs"
            label="Portfolio projects"
            description={`Show up to ${PROPOSAL_PORTFOLIO_MAX} projects that are close to this job.`}
            optional
            max={PROPOSAL_PORTFOLIO_MAX}
            options={portfolio.map((item) => ({ value: item.id, label: item.title }))}
            placeholder="Choose projects"
            searchPlaceholder="Search your projects"
            emptyText="No projects match."
          />
        ) : (
          <div className="space-y-1">
            <p className="type-label">Portfolio projects</p>
            <p className="type-caption text-muted-foreground">
              You have no portfolio projects yet.{" "}
              <Link href={toRoute("/dashboard/portfolio")} className="font-medium text-foreground underline underline-offset-4">
                Add one to your portfolio
              </Link>{" "}
              to show clients your work.
            </p>
          </div>
        )}
        <div className="space-y-1.5">
          <p className="type-label">
            Attachments <span className="font-normal text-muted-foreground">(optional)</span>
          </p>
          <p className="type-caption text-muted-foreground">Up to {PROPOSAL_ATTACHMENTS_MAX} files, such as a plan or samples.</p>
          <FileUpload
            purpose="PROPOSAL_ATTACHMENT"
            maxFiles={PROPOSAL_ATTACHMENTS_MAX}
            value={files}
            disabled={readOnly}
            onUploaded={(file) => setAttachments([...files, file])}
            onRemove={(file) => setAttachments(files.filter((entry) => entry.file !== file.file))}
          />
        </div>
      </FieldGroup>

      <div className="space-y-2">
        <FormRootError control={form.control} />
        {rootErrorType === "PLAN_LIMIT" ? (
          <p className="text-sm">
            <Link href={toRoute("/dashboard/subscription")} className="font-medium underline underline-offset-4">
              See your membership and this month&apos;s usage
            </Link>
          </p>
        ) : null}
        {rootErrorType === "MEMBERSHIP_REQUIRED" ? (
          <p className="text-sm">
            <Link href={membershipHref(pathname)} className="font-medium underline underline-offset-4">
              Choose a membership plan
            </Link>
          </p>
        ) : null}
      </div>

      <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <SubmitButton pending={isPending} pendingLabel={mode === "edit" ? "Saving" : "Sending"}>
          {mode === "edit" ? "Save changes" : "Send proposal"}
        </SubmitButton>
      </div>
    </form>
  );
}
