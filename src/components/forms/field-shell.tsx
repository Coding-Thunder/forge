"use client";

import type * as React from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { cn } from "@/lib/utils";

export interface FieldShellProps {
  id: string;
  label: React.ReactNode;
  description?: React.ReactNode;
  error?: { message?: string };
  optional?: boolean;
  disabled?: boolean;
  hideLabel?: boolean;
  /** Right-aligned next to the label (character counter, "3 of 15"). */
  aside?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/** Narrow an unknown form value to a string array (multi-selects, skill pickers). */
export function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function describedBy(id: string, hasDescription: boolean, hasError: boolean): string | undefined {
  const ids = [hasDescription ? `${id}-description` : null, hasError ? `${id}-error` : null].filter(Boolean);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

/** Label, description, control and error in the standard vertical layout. */
export function FieldShell({
  id,
  label,
  description,
  error,
  optional = false,
  disabled = false,
  hideLabel = false,
  aside,
  className,
  children,
}: FieldShellProps) {
  return (
    <Field data-invalid={Boolean(error)} data-disabled={disabled} className={cn("gap-1.5", className)}>
      <div className={cn("flex items-baseline justify-between gap-3", hideLabel && !aside && "sr-only")}>
        <FieldLabel htmlFor={id} className={cn("type-label", hideLabel && "sr-only")}>
          {label}
          {optional ? <span className="font-normal text-muted-foreground">(optional)</span> : null}
        </FieldLabel>
        {aside}
      </div>
      {description ? (
        <FieldDescription id={`${id}-description`} className="-mt-0.5 type-caption">
          {description}
        </FieldDescription>
      ) : null}
      {children}
      <FieldError id={`${id}-error`} errors={error ? [error] : undefined} className="type-caption" />
    </Field>
  );
}

/** "120 / 5,000" that turns amber near the limit and red over it. */
export function CharacterCount({ length, max }: { length: number; max: number }) {
  const ratio = length / max;
  return (
    <span
      aria-live={ratio >= 0.9 ? "polite" : "off"}
      className={cn(
        "type-caption type-figure shrink-0 tabular-nums",
        ratio > 1 ? "text-destructive" : ratio >= 0.9 ? "text-warning" : "text-muted-foreground",
      )}
    >
      {length.toLocaleString("en-IN")} / {max.toLocaleString("en-IN")}
    </span>
  );
}
