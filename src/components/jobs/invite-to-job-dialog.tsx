"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { MailPlusIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { RadioGroupField, TextareaField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { toRoute } from "@/components/layout/nav";
import { useViewer } from "@/components/layout/viewer-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { INVITATION_MESSAGE_MAX, sendInvitationSchema } from "@/lib/validation/invitations";
import { sendInvitationAction } from "@/server/actions/invitations";
import type { InvitableJobDTO } from "@/server/services/invitations/types";

type InviteInput = z.input<typeof sendInvitationSchema>;
type InviteValues = z.output<typeof sendInvitationSchema>;

const UNAVAILABLE_LABELS: Record<NonNullable<InvitableJobDTO["unavailableReason"]>, string> = {
  INVITED: "Already invited",
  APPLIED: "Already applied",
};

export interface InviteToJobDialogProps {
  freelancerId: string;
  freelancerName: string;
  jobs: InvitableJobDTO[];
  emailVerified: boolean;
  /** Preselects a job (for example on the job's own page). */
  defaultJobId?: string;
  triggerLabel?: string;
  triggerVariant?: "default" | "outline" | "secondary" | "ghost";
  triggerSize?: "default" | "sm";
  className?: string;
}

/** The "Invite to job" dialog: choose one of your open jobs, add an optional note, send. */
export function InviteToJobDialog({
  freelancerId,
  freelancerName,
  jobs,
  emailVerified,
  defaultJobId,
  triggerLabel = "Invite to job",
  triggerVariant = "outline",
  triggerSize = "default",
  className,
}: InviteToJobDialogProps) {
  const router = useRouter();
  const { viewer, readOnly } = useViewer();
  // Sample accounts can't publish a job (§17), so they are not told to post one.
  const sampleAccount = Boolean(viewer?.isDemo);
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const available = jobs.filter((job) => job.unavailableReason === null);
  const initialJob = available.find((job) => job.id === defaultJobId)?.id ?? available[0]?.id ?? "";

  const form = useForm<InviteInput, unknown, InviteValues>({
    resolver: zodResolver(sendInvitationSchema),
    defaultValues: { jobId: initialJob, freelancerId, message: "" },
  });

  const onValid = (values: InviteValues) =>
    startTransition(async () => {
      const result = await sendInvitationAction(values);
      if (handleActionResult(result, { form })) {
        setOpen(false);
        form.reset({ jobId: "", freelancerId, message: "" });
        router.refresh();
      }
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) form.reset({ jobId: initialJob, freelancerId, message: "" });
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant={triggerVariant} size={triggerSize} className={className} disabled={readOnly}>
          <MailPlusIcon data-icon="inline-start" aria-hidden />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Invite {freelancerName}</DialogTitle>
          <DialogDescription>
            They get a notification and a message, and have 14 days to accept and send a proposal.
          </DialogDescription>
        </DialogHeader>

        {jobs.length === 0 ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {sampleAccount
                ? `You have no open jobs to invite ${freelancerName} to. Reopen a paused or closed job first: sample accounts can save drafts but can't publish them.`
                : `You have no open jobs to invite ${freelancerName} to. Post a job first, then invite them to it.`}
            </p>
            <DialogFooter>
              {sampleAccount ? (
                <Button asChild variant="outline">
                  <Link href={toRoute("/client/jobs?tab=paused")}>View paused jobs</Link>
                </Button>
              ) : (
                <Button asChild>
                  <Link href={toRoute("/client/jobs/create")}>Post a job</Link>
                </Button>
              )}
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-5">
            {!emailVerified ? (
              <Alert>
                <AlertDescription>Verify your email address to invite freelancers. The link is in the email we sent when you signed up.</AlertDescription>
              </Alert>
            ) : null}
            <FieldGroup className="gap-5">
              <RadioGroupField
                control={form.control}
                name="jobId"
                label="Job"
                variant="cards"
                options={jobs.map((job) => ({
                  value: job.id,
                  label: job.title,
                  description: job.unavailableReason
                    ? UNAVAILABLE_LABELS[job.unavailableReason]
                    : job.visibility === "INVITE_ONLY"
                      ? "Invite only"
                      : "Public",
                  disabled: job.unavailableReason !== null,
                }))}
              />
              <TextareaField
                control={form.control}
                name="message"
                label="Message"
                optional
                rows={4}
                maxLength={INVITATION_MESSAGE_MAX}
                placeholder="Say why you think they are a good fit."
              />
            </FieldGroup>
            {available.length === 0 ? (
              <p className="type-caption text-muted-foreground">
                {freelancerName} is already invited to or has applied to each of your open jobs.
              </p>
            ) : null}
            <FormRootError control={form.control} />
            <DialogFooter>
              <SubmitButton pending={isPending} pendingLabel="Sending" disabled={!emailVerified || available.length === 0}>
                Send invitation
              </SubmitButton>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
