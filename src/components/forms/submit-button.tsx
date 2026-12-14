"use client";

import type * as React from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useViewer } from "@/components/layout/viewer-provider";

export interface SubmitButtonProps extends Omit<React.ComponentProps<typeof Button>, "type"> {
  /**
   * Pending state from the caller (e.g. `isPending` from useTransition or
   * `form.formState.isSubmitting`). Without it, the button follows the
   * enclosing `<form action>` via useFormStatus.
   */
  pending?: boolean;
  /** Label while pending, e.g. "Sending proposal". */
  pendingLabel?: string;
  /** Keep enabled during support view (only for forms that do not change data, such as search). */
  allowInReadOnly?: boolean;
}

/** Form submit button with a pending spinner. Disabled during support view. */
export function SubmitButton({ pending, pendingLabel, allowInReadOnly = false, disabled, children, ...props }: SubmitButtonProps) {
  const status = useFormStatus();
  const { readOnly } = useViewer();
  const isPending = pending ?? status.pending;
  const blocked = readOnly && !allowInReadOnly;

  const button = (
    <Button type="submit" disabled={disabled || isPending || blocked} aria-busy={isPending || undefined} {...props}>
      {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : null}
      {isPending && pendingLabel ? pendingLabel : children}
    </Button>
  );

  if (!blocked) return button;
  return (
    <span className="inline-flex flex-col gap-1" title="Support view is read-only">
      {button}
      <span className="type-caption text-muted-foreground">Read-only in support view</span>
    </span>
  );
}
