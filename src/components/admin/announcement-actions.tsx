"use client";

import { useId, useState, useTransition } from "react";
import type * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { PencilIcon, PowerIcon, PowerOffIcon, Trash2Icon } from "lucide-react";
import { useController, useForm, type Control } from "react-hook-form";
import { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { FieldShell, describedBy } from "@/components/forms/field-shell";
import { SelectField, SwitchField, TextField, TextareaField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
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
import { Input } from "@/components/ui/input";
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_AUDIENCE_LABELS,
  ANNOUNCEMENT_LEVELS,
  ANNOUNCEMENT_LEVEL_LABELS,
  type AnnouncementAudience,
  type AnnouncementLevel,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { announcementFormSchema, toIstDateTimeInputValue } from "@/lib/validation/admin";
import { objectIdSchema } from "@/lib/validation/common";
import {
  createAnnouncementAction,
  deleteAnnouncementAction,
  setAnnouncementActiveAction,
  updateAnnouncementAction,
} from "@/server/actions/admin/announcements";

/** Create, edit, switch on/off and delete announcements on /admin/announcements (F8). */

export interface AnnouncementEditorItem {
  id: string;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  level: AnnouncementLevel;
  startsAt: string;
  endsAt: string | null;
  isActive: boolean;
}

const editorSchema = announcementFormSchema.and(z.object({ announcementId: objectIdSchema.optional() }));
type EditorInput = z.input<typeof editorSchema>;
type EditorValues = z.output<typeof editorSchema>;

function DateTimeField({
  control,
  name,
  label,
  description,
  optional,
}: {
  control: Control<EditorInput, unknown, EditorValues>;
  name: "startsAt" | "endsAt";
  label: string;
  description?: string;
  optional?: boolean;
}) {
  const id = useId();
  const { field, fieldState } = useController({ control, name });
  const { ref, value: rawValue, onChange, onBlur, name: inputName, disabled } = field;
  const value = typeof rawValue === "string" ? rawValue : "";
  return (
    <FieldShell id={id} label={label} description={description} error={fieldState.error} optional={optional} disabled={disabled}>
      <Input
        id={id}
        ref={ref}
        name={inputName}
        type="datetime-local"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        aria-invalid={fieldState.invalid || undefined}
        aria-describedby={describedBy(id, Boolean(description), Boolean(fieldState.error))}
        className="w-full sm:w-60"
      />
    </FieldShell>
  );
}

export function AnnouncementDialog({ announcement, trigger }: { announcement: AnnouncementEditorItem | null; trigger: React.ReactElement }) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const defaults = (): EditorInput =>
    announcement
      ? {
          announcementId: announcement.id,
          title: announcement.title,
          body: announcement.body,
          audience: announcement.audience,
          level: announcement.level,
          startsAt: toIstDateTimeInputValue(announcement.startsAt),
          endsAt: announcement.endsAt ? toIstDateTimeInputValue(announcement.endsAt) : "",
          isActive: announcement.isActive,
        }
      : {
          title: "",
          body: "",
          audience: "ALL",
          level: "INFO",
          startsAt: toIstDateTimeInputValue(new Date()),
          endsAt: "",
          isActive: true,
        };
  const form = useForm<EditorInput, unknown, EditorValues>({ resolver: zodResolver(editorSchema), defaultValues: defaults() });

  const onValid = (values: EditorValues) =>
    startTransition(async () => {
      const fields = {
        title: values.title,
        body: values.body,
        audience: values.audience,
        level: values.level,
        startsAt: values.startsAt,
        endsAt: values.endsAt,
        isActive: values.isActive,
      };
      const result = announcement
        ? await updateAnnouncementAction({ ...fields, announcementId: announcement.id })
        : await createAnnouncementAction(fields);
      if (handleActionResult(result, { form })) setOpen(false);
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) form.reset(defaults());
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{announcement ? "Edit announcement" : "New announcement"}</DialogTitle>
          <DialogDescription>Shown as a banner to its audience between the start and end, while it is on. Times are India time.</DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
          <TextField control={form.control} name="title" label="Title" maxLength={LIMITS.announcement.titleMax} showCount />
          <TextareaField control={form.control} name="body" label="Message" rows={4} maxLength={LIMITS.announcement.bodyMax} />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              control={form.control}
              name="audience"
              label="Audience"
              options={ANNOUNCEMENT_AUDIENCES.map((audience) => ({ value: audience, label: ANNOUNCEMENT_AUDIENCE_LABELS[audience] }))}
            />
            <SelectField
              control={form.control}
              name="level"
              label="Level"
              options={ANNOUNCEMENT_LEVELS.map((level) => ({ value: level, label: ANNOUNCEMENT_LEVEL_LABELS[level] }))}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <DateTimeField control={form.control} name="startsAt" label="Starts" />
            <DateTimeField control={form.control} name="endsAt" label="Ends" optional description="Leave empty to keep it running." />
          </div>
          <SwitchField control={form.control} name="isActive" label="On" description="Turn off to hide it without deleting it." />
          <FormRootError control={form.control} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <SubmitButton pending={isPending} pendingLabel="Saving">
              {announcement ? "Save announcement" : "Create announcement"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AnnouncementRowActions({ announcement }: { announcement: AnnouncementEditorItem }) {
  const [isPending, startTransition] = useTransition();
  return (
    <div className="flex flex-wrap justify-end gap-1">
      <AnnouncementDialog
        announcement={announcement}
        trigger={
          <Button variant="ghost" size="sm">
            <PencilIcon data-icon="inline-start" aria-hidden />
            Edit
          </Button>
        }
      />
      <Button
        variant="ghost"
        size="sm"
        disabled={isPending}
        onClick={() =>
          startTransition(async () => {
            handleActionResult(
              await setAnnouncementActiveAction({ announcementId: announcement.id, isActive: !announcement.isActive }),
            );
          })
        }
      >
        {announcement.isActive ? (
          <PowerOffIcon data-icon="inline-start" aria-hidden />
        ) : (
          <PowerIcon data-icon="inline-start" aria-hidden />
        )}
        {announcement.isActive ? "Turn off" : "Turn on"}
      </Button>
      <ConfirmDialog
        trigger={
          <Button variant="ghost" size="sm" className="text-destructive">
            <Trash2Icon data-icon="inline-start" aria-hidden />
            Delete
          </Button>
        }
        title="Delete this announcement?"
        description={`"${announcement.title}" is removed for good. Turn it off instead to keep it for later.`}
        confirmLabel="Delete announcement"
        destructive
        onConfirm={async () => handleActionResult(await deleteAnnouncementAction({ announcementId: announcement.id }))}
      />
    </div>
  );
}
