"use client";

import { CircleAlertIcon } from "lucide-react";
import { useFormState, type Control, type FieldValues } from "react-hook-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

/**
 * Shows the form-level error set by `applyActionError` (conflicts, plan
 * limits, rate limits, read-only). Place it above the submit button.
 */
export function FormRootError<TFieldValues extends FieldValues, TContext, TTransformed>({
  control,
  className,
}: {
  control: Control<TFieldValues, TContext, TTransformed>;
  className?: string;
}) {
  const { errors } = useFormState({ control });
  const message = errors.root?.server?.message;
  if (!message) return null;
  return (
    <Alert variant="destructive" className={cn("border-destructive/30 bg-destructive-soft", className)}>
      <CircleAlertIcon aria-hidden />
      <AlertDescription className="text-destructive">{message}</AlertDescription>
    </Alert>
  );
}
