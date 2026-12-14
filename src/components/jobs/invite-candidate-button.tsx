"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { MailPlusIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { TextareaField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { useViewer } from "@/components/layout/viewer-provider";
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
import { INVITATION_MESSAGE_MAX, sendInvitationSchema } from "@/lib/validation/invitations";
import { sendInvitationAction } from "@/server/actions/invitations";

type InviteInput = z.input<typeof sendInvitationSchema>;
type InviteValues = z.output<typeof sendInvitationSchema>;

export interface InviteCandidateButtonProps {
  jobId: string;
  jobTitle: string;
  freelancerId: string;
  freelancerName: string;
  disabled?: boolean;
}

/** Invites one freelancer to this job, with an optional note. */
export function InviteCandidateButton({ jobId, jobTitle, freelancerId, freelancerName, disabled = false }: InviteCandidateButtonProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const form = useForm<InviteInput, unknown, InviteValues>({
    resolver: zodResolver(sendInvitationSchema),
    defaultValues: { jobId, freelancerId, message: "" },
  });

  const onValid = (values: InviteValues) =>
    startTransition(async () => {
      const result = await sendInvitationAction(values);
      if (handleActionResult(result, { form })) {
        setOpen(false);
        router.refresh();
      }
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) form.reset({ jobId, freelancerId, message: "" });
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" disabled={disabled || readOnly}>
          <MailPlusIcon data-icon="inline-start" aria-hidden />
          Invite
          <span className="sr-only"> {freelancerName}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite {freelancerName}</DialogTitle>
          <DialogDescription>
            To apply to &ldquo;{jobTitle}&rdquo;. They have 14 days to accept.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
          <TextareaField
            control={form.control}
            name="message"
            label="Message"
            optional
            rows={4}
            maxLength={INVITATION_MESSAGE_MAX}
            placeholder="Say why you think they are a good fit."
          />
          <FormRootError control={form.control} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <SubmitButton pending={isPending} pendingLabel="Sending">
              Send invitation
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
