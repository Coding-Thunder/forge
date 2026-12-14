"use client";

import { useId, useState, useTransition } from "react";
import type * as React from "react";
import { TriangleAlertIcon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { useViewer } from "@/components/layout/viewer-provider";
import { cn } from "@/lib/utils";

export interface ConfirmDialogProps {
  /** The element that opens the dialog (rendered with asChild). Omit when controlling `open`. */
  trigger?: React.ReactElement;
  title: string;
  description: React.ReactNode;
  /** Verb for the confirm button: "Delete job", "Withdraw proposal". */
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  /**
   * Runs on confirm. The dialog stays open with a spinner while it runs and
   * closes when it resolves, unless it returns `false` (keep open, e.g. on error).
   */
  onConfirm: () => Promise<boolean | void> | boolean | void;
  /** Require typing this exact text first (for irreversible operations). */
  confirmText?: string;
  /** Extra content between the description and the buttons (a reason field, a summary). */
  children?: React.ReactNode;
  /** Disable the confirm button (e.g. until a reason is entered). */
  confirmDisabled?: boolean;
  /** Allow confirming during support view (only for non-mutating confirmations). */
  allowInReadOnly?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

/** Confirmation for destructive or consequential actions. */
export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
  confirmText,
  children,
  confirmDisabled = false,
  allowInReadOnly = false,
  open: openProp,
  onOpenChange,
  className,
}: ConfirmDialogProps) {
  const { readOnly } = useViewer();
  const [internalOpen, setInternalOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [isPending, startTransition] = useTransition();
  const inputId = useId();
  const open = openProp ?? internalOpen;

  function setOpen(next: boolean) {
    if (isPending && !next) return;
    if (!next) setTyped("");
    if (openProp === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  }

  const blockedByReadOnly = readOnly && !allowInReadOnly;
  const textMatches = !confirmText || typed.trim() === confirmText;
  const canConfirm = !blockedByReadOnly && textMatches && !confirmDisabled && !isPending;

  function confirm() {
    startTransition(async () => {
      const result = await onConfirm();
      if (result !== false) {
        setTyped("");
        if (openProp === undefined) setInternalOpen(false);
        onOpenChange?.(false);
      }
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      {trigger ? <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger> : null}
      <AlertDialogContent className={cn("sm:max-w-md", className)}>
        <AlertDialogHeader>
          {destructive ? (
            <AlertDialogMedia className="bg-destructive-soft text-destructive">
              <TriangleAlertIcon className="size-5" aria-hidden />
            </AlertDialogMedia>
          ) : null}
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div>{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {confirmText ? (
          <div className="space-y-1.5">
            <Label htmlFor={inputId} className="font-normal text-muted-foreground">
              Type <span className="type-figure font-medium text-foreground">{confirmText}</span> to confirm
            </Label>
            <Input
              id={inputId}
              value={typed}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>
        ) : null}
        {blockedByReadOnly ? (
          <p className="type-caption text-muted-foreground">Support view is read-only. End the support view to make changes.</p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>{cancelLabel}</AlertDialogCancel>
          <Button
            type="button"
            variant={destructive ? "destructive" : "default"}
            disabled={!canConfirm}
            onClick={confirm}
            className={cn(destructive && "bg-destructive text-destructive-foreground hover:bg-destructive/90")}
          >
            {isPending ? <Spinner data-icon="inline-start" /> : null}
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
