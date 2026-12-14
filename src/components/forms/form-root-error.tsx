"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Route } from "next";
import { CircleAlertIcon } from "lucide-react";
import { useFormState, type Control, type FieldValues } from "react-hook-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { actionErrorLink } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * Shows the form-level error set by `applyActionError` (conflicts, plan
 * limits, rate limits, read-only). A membership error (§18) adds a "Choose a
 * plan" link to /membership. Place it above the submit button.
 */
export function FormRootError<TFieldValues extends FieldValues, TContext, TTransformed>({
  control,
  className,
}: {
  control: Control<TFieldValues, TContext, TTransformed>;
  className?: string;
}) {
  const { errors } = useFormState({ control });
  const pathname = usePathname();
  const message = errors.root?.server?.message;
  if (!message) return null;
  const code = errors.root?.server?.type;
  const link = typeof code === "string" ? actionErrorLink({ code }, pathname) : null;
  return (
    <Alert variant="destructive" className={cn("border-destructive/30 bg-destructive-soft", className)}>
      <CircleAlertIcon aria-hidden />
      <AlertDescription className="text-destructive">
        <span>{message}</span>
        {link ? (
          <Link href={link.href as Route} className="font-medium text-foreground underline underline-offset-2">
            {link.label}
          </Link>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
