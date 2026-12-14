"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { PencilIcon, PlusIcon } from "lucide-react";
import { useForm } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { DateField, MoneyField, TextareaField, TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import type { ContractType } from "@/lib/domain/enums";
import { toIstDateInputValue } from "@/lib/format";
import { rupeesInputFromMinor } from "@/lib/forms";
import {
  MILESTONE_DESCRIPTION_MAX,
  MILESTONE_TITLE_MAX,
  milestoneDraftSchema,
  type MilestoneDraftInput,
  type MilestoneDraftValues,
} from "@/lib/validation/milestones";
import { addMilestoneAction, updateMilestoneAction } from "@/server/actions/milestones";

export interface MilestoneFormDialogProps {
  contractId: string;
  contractType: ContractType;
  freelancerName: string;
  /** The milestone to edit; omit to add a new one. */
  milestone?: { id: string; title: string; description: string | null; amount: number; dueDate: string | null };
}

const EMPTY: MilestoneDraftInput = { title: "", description: "", amount: "", dueDate: "" };

/** Adds a milestone to an active contract, or edits one that has not started (client). */
export function MilestoneFormDialog({ contractId, contractType, freelancerName, milestone }: MilestoneFormDialogProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const editing = Boolean(milestone);
  const hourly = contractType === "HOURLY";
  const form = useForm<MilestoneDraftInput, unknown, MilestoneDraftValues>({
    resolver: zodResolver(milestoneDraftSchema),
    defaultValues: milestone
      ? {
          title: milestone.title,
          description: milestone.description ?? "",
          amount: rupeesInputFromMinor(milestone.amount),
          dueDate: milestone.dueDate ? toIstDateInputValue(milestone.dueDate) : "",
        }
      : EMPTY,
  });

  function changeOpen(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (!next) form.clearErrors();
  }

  const onValid = () =>
    startTransition(async () => {
      // The raw values (rupee text, "YYYY-MM-DD") go to the action, which parses them with the same schema.
      const values = form.getValues();
      const result = milestone
        ? await updateMilestoneAction({ milestoneId: milestone.id, ...values })
        : await addMilestoneAction({ contractId, ...values });
      if (!handleActionResult(result, { form })) return;
      setOpen(false);
      form.reset(milestone ? values : EMPTY);
      router.refresh();
    });

  const totalNote = hourly
    ? `A billing period at the agreed hourly rate. ${freelancerName} is told about the change.`
    : `The contract total changes to the sum of the milestones. ${freelancerName} is told about the change.`;

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        {milestone ? (
          <Button type="button" variant="ghost" size="sm" disabled={readOnly} aria-label={`Edit ${milestone.title}`}>
            <PencilIcon data-icon="inline-start" aria-hidden />
            Edit
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" disabled={readOnly}>
            <PlusIcon data-icon="inline-start" aria-hidden />
            {hourly ? "Add billing period" : "Add milestone"}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit milestone" : hourly ? "Add a billing period" : "Add a milestone"}</DialogTitle>
          <DialogDescription>{totalNote}</DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-5">
          <FieldGroup className="gap-5">
            <TextField
              control={form.control}
              name="title"
              label="Title"
              placeholder={hourly ? "Week 3" : "Homepage design"}
              maxLength={MILESTONE_TITLE_MAX}
              showCount
            />
            <div className="grid gap-5 sm:grid-cols-2">
              <MoneyField
                control={form.control}
                name="amount"
                label={hourly ? "Amount for this period" : "Amount"}
                description={hourly ? "Hours worked times the hourly rate." : undefined}
              />
              <DateField control={form.control} name="dueDate" label="Due date" optional />
            </div>
            <TextareaField
              control={form.control}
              name="description"
              label="What is included"
              optional
              rows={4}
              maxLength={MILESTONE_DESCRIPTION_MAX}
            />
          </FieldGroup>
          <FormRootError control={form.control} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <SubmitButton pending={isPending} pendingLabel="Saving">
              {editing ? "Save milestone" : hourly ? "Add billing period" : "Add milestone"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
