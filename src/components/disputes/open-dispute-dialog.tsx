"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { ShieldAlertIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { SelectField, TextareaField } from "@/components/forms/fields";
import { FileUpload, type UploadedFile } from "@/components/forms/file-upload";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { DISPUTE_REASON_LABELS, DISPUTE_REASONS } from "@/lib/domain/enums";
import {
  DISPUTE_DESCRIPTION_MAX,
  DISPUTE_DESCRIPTION_MIN,
  DISPUTE_EVIDENCE_MAX,
  openDisputeSchema,
} from "@/lib/validation/disputes";
import { openDisputeAction } from "@/server/actions/disputes";

/** Select value for "the whole contract" (Radix Select items cannot use an empty value). */
const WHOLE_CONTRACT = "contract";

// The shared schema's reason and description, plus the scope picker; the action re-checks everything.
const disputeFormSchema = openDisputeSchema.pick({ reason: true, description: true }).extend({ scope: z.string() });
type DisputeFormInput = z.input<typeof disputeFormSchema>;
type DisputeFormValues = z.output<typeof disputeFormSchema>;

const REASON_OPTIONS = DISPUTE_REASONS.map((reason) => ({ value: reason, label: DISPUTE_REASON_LABELS[reason] }));

export interface OpenDisputeDialogProps {
  contractId: string;
  /** Milestones the dispute can be about (not cancelled). */
  milestones: { id: string; title: string }[];
  otherPartyName: string;
}

/** Opens a dispute on an active contract: reason, scope, what happened and supporting files. */
export function OpenDisputeDialog({ contractId, milestones, otherPartyName }: OpenDisputeDialogProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [isPending, startTransition] = useTransition();
  const form = useForm<DisputeFormInput, unknown, DisputeFormValues>({
    resolver: zodResolver(disputeFormSchema),
    defaultValues: { scope: WHOLE_CONTRACT, description: "" },
  });

  function changeOpen(next: boolean) {
    if (isPending) return;
    setOpen(next);
  }

  const onValid = (values: DisputeFormValues) =>
    startTransition(async () => {
      const result = await openDisputeAction({
        contractId,
        milestoneId: values.scope === WHOLE_CONTRACT ? null : values.scope,
        reason: values.reason,
        description: values.description,
        evidence: files.map((file) => file.file),
      });
      if (handleActionResult(result, { form })) {
        setOpen(false);
        setFiles([]);
        form.reset();
        router.refresh();
      }
    });

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" disabled={readOnly}>
          <ShieldAlertIcon data-icon="inline-start" aria-hidden />
          Open a dispute
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Open a dispute</DialogTitle>
          <DialogDescription>
            For when you and {otherPartyName} cannot agree. The FORGE team reviews the dispute and decides whether the contract
            resumes, is completed or is cancelled. Until then, milestone work and payments on this contract are paused.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-5">
          <FieldGroup className="gap-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <SelectField control={form.control} name="reason" label="Reason" options={REASON_OPTIONS} placeholder="Choose a reason" />
              <SelectField
                control={form.control}
                name="scope"
                label="About"
                options={[
                  { value: WHOLE_CONTRACT, label: "The whole contract" },
                  ...milestones.map((milestone) => ({ value: milestone.id, label: milestone.title })),
                ]}
              />
            </div>
            <TextareaField
              control={form.control}
              name="description"
              label="What happened"
              description={`Explain the problem and the outcome you want. ${otherPartyName} can read this.`}
              rows={6}
              minLength={DISPUTE_DESCRIPTION_MIN}
              maxLength={DISPUTE_DESCRIPTION_MAX}
            />
            <div className="space-y-1.5">
              <p className="type-label">
                Evidence <span className="font-normal text-muted-foreground">(optional)</span>
              </p>
              <p className="type-caption text-muted-foreground">
                Up to {DISPUTE_EVIDENCE_MAX} files, such as screenshots, documents or the delivered work. Only the two of you and the
                FORGE team can open them.
              </p>
              <FileUpload
                purpose="DISPUTE_EVIDENCE"
                maxFiles={DISPUTE_EVIDENCE_MAX}
                value={files}
                disabled={readOnly || isPending}
                onUploaded={(file) => setFiles((current) => [...current, file])}
                onRemove={(file) => setFiles((current) => current.filter((entry) => entry.file !== file.file))}
              />
            </div>
          </FieldGroup>
          <FormRootError control={form.control} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <SubmitButton pending={isPending} pendingLabel="Opening dispute" variant="destructive">
              Open dispute
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
