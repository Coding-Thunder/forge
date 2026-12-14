"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { TextareaField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { CLIENT_NOTE_MAX, clientNoteSchema } from "@/lib/validation/proposals";
import { setClientNoteAction } from "@/server/actions/proposals";

type NoteInput = z.input<typeof clientNoteSchema>;
type NoteValues = z.output<typeof clientNoteSchema>;

/** The client's private note on a proposal. Never shown to the freelancer. */
export function ClientNoteForm({ proposalId, note }: { proposalId: string; note: string | null }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const form = useForm<NoteInput, unknown, NoteValues>({
    resolver: zodResolver(clientNoteSchema),
    defaultValues: { proposalId, note: note ?? "" },
  });

  const onValid = (values: NoteValues) =>
    startTransition(async () => {
      const result = await setClientNoteAction(values);
      if (handleActionResult(result, { form })) {
        form.reset({ proposalId, note: values.note ?? "" });
        router.refresh();
      }
    });

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-3">
      <TextareaField
        control={form.control}
        name="note"
        label="Private note"
        description="Only you can see this."
        optional
        rows={3}
        maxLength={CLIENT_NOTE_MAX}
      />
      <FormRootError control={form.control} />
      <div className="flex justify-end">
        <SubmitButton size="sm" variant="outline" pending={isPending} pendingLabel="Saving" disabled={!form.formState.isDirty}>
          Save note
        </SubmitButton>
      </div>
    </form>
  );
}
