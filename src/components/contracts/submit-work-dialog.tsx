"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { SendIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { TextareaField } from "@/components/forms/fields";
import { FileUpload, type UploadedFile } from "@/components/forms/file-upload";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { useViewer } from "@/components/layout/viewer-provider";
import { RichTextDisplay } from "@/components/shared/rich-text-display";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { SUBMISSION_FILES_MAX, SUBMISSION_LINKS_MAX, SUBMISSION_NOTE_MAX, submitMilestoneSchema } from "@/lib/validation/milestones";
import { submitMilestoneAction } from "@/server/actions/milestones";

// The shared schema without the files, which the upload list below supplies.
const submitFormSchema = submitMilestoneSchema.omit({ fileIds: true });
type SubmitFormInput = z.input<typeof submitFormSchema>;
type SubmitFormValues = z.output<typeof submitFormSchema>;

export interface SubmitWorkDialogProps {
  milestoneId: string;
  milestoneTitle: string;
  clientName: string;
  /** The client asked for changes: the dialog shows their latest request. */
  changeRequest?: string | null;
}

/** The freelancer sends a milestone's work for review: a note, links and files. */
export function SubmitWorkDialog({ milestoneId, milestoneTitle, clientName, changeRequest = null }: SubmitWorkDialogProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [isPending, startTransition] = useTransition();
  const form = useForm<SubmitFormInput, unknown, SubmitFormValues>({
    resolver: zodResolver(submitFormSchema),
    defaultValues: { milestoneId, note: "", links: "" },
  });
  const resubmitting = Boolean(changeRequest);

  function changeOpen(next: boolean) {
    if (isPending) return;
    setOpen(next);
  }

  const onValid = () =>
    startTransition(async () => {
      const result = await submitMilestoneAction({ ...form.getValues(), fileIds: files.map((file) => file.file) });
      if (!handleActionResult(result, { form })) return;
      setOpen(false);
      setFiles([]);
      form.reset();
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" disabled={readOnly}>
          <SendIcon data-icon="inline-start" aria-hidden />
          {resubmitting ? "Submit changes" : "Submit work"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{resubmitting ? "Submit the changes" : "Submit work for review"}</DialogTitle>
          <DialogDescription>
            &ldquo;{milestoneTitle}&rdquo; goes to {clientName}, who can approve it or ask for changes.
          </DialogDescription>
        </DialogHeader>
        {changeRequest ? (
          <div className="space-y-1 rounded-md border bg-muted/40 p-3">
            <p className="type-label text-muted-foreground">{clientName} asked for</p>
            <RichTextDisplay text={changeRequest} className="text-sm" />
          </div>
        ) : null}
        <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-5">
          <FieldGroup className="gap-5">
            <TextareaField
              control={form.control}
              name="note"
              label="Note to the client"
              description="What you delivered and anything they should check."
              rows={5}
              maxLength={SUBMISSION_NOTE_MAX}
            />
            <TextareaField
              control={form.control}
              name="links"
              label="Links"
              optional
              description={`One per line, up to ${SUBMISSION_LINKS_MAX}, such as a live preview, a design file or a repository.`}
              rows={3}
            />
            <div className="space-y-1.5">
              <p className="type-label">
                Files <span className="font-normal text-muted-foreground">(optional)</span>
              </p>
              <p className="type-caption text-muted-foreground">
                Up to {SUBMISSION_FILES_MAX} files. They are private to this contract: you, {clientName} and the FORGE team can open
                them.
              </p>
              <FileUpload
                purpose="DELIVERABLE"
                maxFiles={SUBMISSION_FILES_MAX}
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
            <SubmitButton pending={isPending} pendingLabel="Submitting">
              {resubmitting ? "Submit changes" : "Submit work"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
