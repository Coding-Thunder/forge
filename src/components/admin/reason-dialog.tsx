"use client";

import { useId, useState } from "react";
import type * as React from "react";
import type { z } from "zod";
import { handleActionResult } from "@/components/forms/action-feedback";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResultLike } from "@/lib/forms";

export interface ReasonDialogProps<TInput, TData> {
  trigger: React.ReactElement;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  reasonLabel?: string;
  reasonHint?: string;
  placeholder?: string;
  minLength: number;
  maxLength: number;
  /** Name of the text field in the action input, for its field errors. Default "reason". */
  field?: string;
  /** The action's schema: the input is checked with it before sending. */
  schema: z.ZodType;
  buildInput: (text: string) => TInput;
  action: (input: TInput) => Promise<ActionResultLike<TData>>;
  onSuccess?: (data: TData) => void;
  /** Extra content above the text field (a summary of what will change). */
  children?: React.ReactNode;
}

/**
 * A confirmation that needs a written reason (suspend, ban, remove a job,
 * refund, ...). The reason is validated with the action's own schema, sent
 * with the action, and kept in the audit log.
 */
export function ReasonDialog<TInput, TData>({
  trigger,
  title,
  description,
  confirmLabel,
  destructive = false,
  reasonLabel = "Reason",
  reasonHint,
  placeholder,
  minLength,
  maxLength,
  field = "reason",
  schema,
  buildInput,
  action,
  onSuccess,
  children,
}: ReasonDialogProps<TInput, TData>) {
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const length = text.trim().length;

  async function confirm(): Promise<boolean> {
    const input = buildInput(text);
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues.find((entry) => entry.path[0] === field) ?? parsed.error.issues[0];
      setError(issue?.message ?? "Check the reason and try again.");
      return false;
    }
    const result = await action(input);
    if (!handleActionResult(result)) {
      setError(result.ok ? null : (result.error.fieldErrors?.[field]?.[0] ?? null));
      return false;
    }
    setText("");
    setError(null);
    onSuccess?.(result.data);
    return true;
  }

  return (
    <ConfirmDialog
      trigger={trigger}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      destructive={destructive}
      confirmDisabled={length < minLength || length > maxLength}
      onOpenChange={(open) => {
        if (!open) setError(null);
      }}
      onConfirm={confirm}
    >
      {children}
      <div className="space-y-1.5">
        <Label htmlFor={id}>{reasonLabel}</Label>
        <Textarea
          id={id}
          value={text}
          rows={3}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint`}
          onChange={(event) => {
            setText(event.target.value);
            if (error) setError(null);
          }}
        />
        <p id={`${id}-hint`} className="type-caption flex justify-between gap-3 text-muted-foreground">
          <span>
            {error ? (
              <span className="text-destructive">{error}</span>
            ) : (
              (reasonHint ?? `At least ${minLength} characters. Kept in the audit log.`)
            )}
          </span>
          <span className="tabular-nums">
            {length}/{maxLength}
          </span>
        </p>
      </div>
    </ConfirmDialog>
  );
}
