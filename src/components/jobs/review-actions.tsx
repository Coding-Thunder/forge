"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { BookmarkMinusIcon, BookmarkPlusIcon, ThumbsDownIcon } from "lucide-react";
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
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import type { ProposalStatus } from "@/lib/domain/enums";
import { REJECTION_MESSAGE_MAX, rejectProposalSchema } from "@/lib/validation/proposals";
import { rejectProposalAction, shortlistProposalAction, unshortlistProposalAction } from "@/server/actions/proposals";

type RejectInput = z.input<typeof rejectProposalSchema>;
type RejectValues = z.output<typeof rejectProposalSchema>;

export interface ReviewActionsProps {
  proposalId: string;
  status: ProposalStatus;
  freelancerName: string;
  size?: "default" | "sm";
}

/** Shortlist, move back and decline (with an optional message) for one proposal. */
export function ReviewActions({ proposalId, status, freelancerName, size = "default" }: ReviewActionsProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [isPending, startTransition] = useTransition();
  const [declineOpen, setDeclineOpen] = useState(false);
  const form = useForm<RejectInput, unknown, RejectValues>({
    resolver: zodResolver(rejectProposalSchema),
    defaultValues: { proposalId, message: "" },
  });

  if (status !== "SUBMITTED" && status !== "SHORTLISTED") return null;

  function toggleShortlist() {
    startTransition(async () => {
      const result =
        status === "SUBMITTED"
          ? await shortlistProposalAction({ proposalId })
          : await unshortlistProposalAction({ proposalId });
      if (handleActionResult(result)) router.refresh();
    });
  }

  const onDecline = (values: RejectValues) =>
    startTransition(async () => {
      const result = await rejectProposalAction(values);
      if (handleActionResult(result, { form })) {
        setDeclineOpen(false);
        router.refresh();
      }
    });

  return (
    <>
      <Button type="button" size={size} variant={status === "SUBMITTED" ? "outline" : "ghost"} disabled={readOnly || isPending} onClick={toggleShortlist}>
        {isPending && !declineOpen ? (
          <Spinner data-icon="inline-start" aria-hidden />
        ) : status === "SUBMITTED" ? (
          <BookmarkPlusIcon data-icon="inline-start" aria-hidden />
        ) : (
          <BookmarkMinusIcon data-icon="inline-start" aria-hidden />
        )}
        {status === "SUBMITTED" ? "Shortlist" : "Remove from shortlist"}
      </Button>
      <Button
        type="button"
        size={size}
        variant="ghost"
        disabled={readOnly || isPending}
        onClick={() => {
          form.reset({ proposalId, message: "" });
          setDeclineOpen(true);
        }}
      >
        <ThumbsDownIcon data-icon="inline-start" aria-hidden />
        Decline
      </Button>
      <Dialog open={declineOpen} onOpenChange={setDeclineOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Decline {freelancerName}&apos;s proposal?</DialogTitle>
            <DialogDescription>They are told the proposal was not selected. You can add a short note.</DialogDescription>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(onDecline)} noValidate className="space-y-4">
            <TextareaField
              control={form.control}
              name="message"
              label="Message to the freelancer"
              optional
              rows={4}
              maxLength={REJECTION_MESSAGE_MAX}
              placeholder="Thanks for applying. We went with someone whose experience is closer to the brief."
            />
            <FormRootError control={form.control} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDeclineOpen(false)}>
                Cancel
              </Button>
              <SubmitButton pending={isPending} pendingLabel="Declining">
                Decline proposal
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
