"use client";

import { useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ScaleIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { RadioGroupField, TextareaField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { DISPUTE_OUTCOMES, DISPUTE_OUTCOME_LABELS } from "@/lib/domain/enums";
import {
  DISPUTE_NOTE_MAX,
  DISPUTE_RESOLUTION_NOTE_MAX,
  addDisputeNoteSchema,
  resolveDisputeSchema,
} from "@/lib/validation/disputes";
import { addDisputeNoteAction, resolveDisputeAction, setDisputeUnderReviewAction } from "@/server/actions/disputes";

/** Dispute controls on /admin/disputes/[id]; every change is F5's dispute action and service. */

export function StartReviewButton({ disputeId }: { disputeId: string }) {
  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline">
          <ScaleIcon data-icon="inline-start" aria-hidden />
          Move under review
        </Button>
      }
      title="Move this dispute under review?"
      description="Both parties are told the FORGE team is reviewing it. They can still add evidence."
      confirmLabel="Move under review"
      onConfirm={async () => handleActionResult(await setDisputeUnderReviewAction({ disputeId }))}
    />
  );
}

type NoteInput = z.input<typeof addDisputeNoteSchema>;
type NoteValues = z.output<typeof addDisputeNoteSchema>;

export function DisputeNoteForm({ disputeId }: { disputeId: string }) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<NoteInput, unknown, NoteValues>({
    resolver: zodResolver(addDisputeNoteSchema),
    defaultValues: { disputeId, body: "" },
  });
  const onValid = (values: NoteValues) =>
    startTransition(async () => {
      if (handleActionResult(await addDisputeNoteAction(values), { form })) form.reset({ disputeId, body: "" });
    });
  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-3">
      <TextareaField
        control={form.control}
        name="body"
        label="Internal note"
        description="Only the FORGE team sees notes."
        rows={3}
        maxLength={DISPUTE_NOTE_MAX}
      />
      <FormRootError control={form.control} />
      <SubmitButton pending={isPending} pendingLabel="Adding note" variant="outline">
        Add note
      </SubmitButton>
    </form>
  );
}

type ResolveInput = z.input<typeof resolveDisputeSchema>;
type ResolveValues = z.output<typeof resolveDisputeSchema>;

const OUTCOME_DESCRIPTIONS = {
  RESUME_CONTRACT: "The contract becomes active again and work continues.",
  COMPLETE_CONTRACT: "The contract is completed and both parties can leave reviews.",
  CANCEL_CONTRACT: "The contract is cancelled.",
} as const;

export function ResolveDisputeForm({ disputeId }: { disputeId: string }) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<ResolveInput, unknown, ResolveValues>({
    resolver: zodResolver(resolveDisputeSchema),
    defaultValues: { disputeId, outcome: "RESUME_CONTRACT", note: "" },
  });
  const onValid = (values: ResolveValues) =>
    startTransition(async () => {
      handleActionResult(await resolveDisputeAction(values), { form });
    });
  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
      <RadioGroupField
        control={form.control}
        name="outcome"
        label="Outcome"
        options={DISPUTE_OUTCOMES.map((outcome) => ({
          value: outcome,
          label: DISPUTE_OUTCOME_LABELS[outcome],
          description: OUTCOME_DESCRIPTIONS[outcome],
        }))}
      />
      <TextareaField
        control={form.control}
        name="note"
        label="Decision"
        description="Both parties see this explanation. FORGE does not hold or move money in a dispute."
        rows={4}
        maxLength={DISPUTE_RESOLUTION_NOTE_MAX}
      />
      <FormRootError control={form.control} />
      <SubmitButton pending={isPending} pendingLabel="Resolving">
        Resolve dispute
      </SubmitButton>
    </form>
  );
}
