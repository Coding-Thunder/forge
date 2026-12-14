import Link from "next/link";
import type { Route } from "next";
import { CheckIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StepperStep {
  id: string;
  label: string;
  description?: string;
  /** Completed steps with an href become links (for revisiting saved steps). */
  href?: Route;
}

export interface StepperProps {
  steps: StepperStep[];
  /** Zero-based index of the current step. Steps before it are complete. */
  current: number;
  orientation?: "horizontal" | "vertical";
  /** Accessible name, e.g. "Onboarding progress". */
  label?: string;
  className?: string;
}

type StepState = "complete" | "current" | "upcoming";

function StepMarker({ index, state }: { index: number; state: StepState }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium ring-1 transition-colors",
        state === "complete" && "bg-foreground text-background ring-foreground",
        state === "current" && "bg-primary-soft text-primary-strong ring-primary",
        state === "upcoming" && "bg-card text-muted-foreground ring-border",
      )}
    >
      {state === "complete" ? <CheckIcon className="size-3.5" /> : <span className="type-figure">{index + 1}</span>}
    </span>
  );
}

/**
 * Progress through a multi-step flow. On small screens the horizontal variant
 * collapses to "Step 3 of 10" with a progress bar.
 */
export function Stepper({ steps, current, orientation = "horizontal", label = "Progress", className }: StepperProps) {
  const clamped = Math.min(Math.max(current, 0), Math.max(steps.length - 1, 0));
  const currentStep = steps[clamped];
  const stateOf = (index: number): StepState => (index < clamped ? "complete" : index === clamped ? "current" : "upcoming");

  const list = (
    <ol
      className={cn(
        orientation === "horizontal" ? "hidden items-start gap-2 md:flex" : "flex flex-col gap-0",
      )}
    >
      {steps.map((step, index) => {
        const state = stateOf(index);
        const isLast = index === steps.length - 1;
        const content = (
          <>
            <StepMarker index={index} state={state} />
            <span className="min-w-0">
              <span
                className={cn(
                  "block type-label",
                  state === "upcoming" ? "text-muted-foreground" : "text-foreground",
                  orientation === "horizontal" && "truncate",
                  orientation === "horizontal" && steps.length > 6 && state !== "current" && "sr-only xl:not-sr-only",
                )}
              >
                {step.label}
              </span>
              {step.description && orientation === "vertical" ? (
                <span className="block type-caption text-muted-foreground">{step.description}</span>
              ) : null}
            </span>
          </>
        );
        const linkable = state === "complete" && step.href;
        return (
          <li
            key={step.id}
            aria-current={state === "current" ? "step" : undefined}
            className={cn(
              "relative",
              orientation === "horizontal" ? "flex min-w-0 flex-1 items-center gap-2" : "flex gap-3 pb-5 last:pb-0",
            )}
          >
            {orientation === "vertical" && !isLast ? (
              <span
                aria-hidden
                className={cn("absolute top-7 bottom-1 left-3 w-px", index < clamped ? "bg-foreground" : "bg-border")}
              />
            ) : null}
            {linkable && step.href ? (
              <Link
                href={step.href}
                className={cn(
                  "flex min-w-0 gap-2 rounded-md hover:text-primary-strong",
                  orientation === "horizontal" ? "items-center" : "items-start gap-3",
                )}
              >
                {content}
              </Link>
            ) : (
              <span className={cn("flex min-w-0 gap-2", orientation === "horizontal" ? "items-center" : "items-start gap-3")}>
                {content}
              </span>
            )}
            {orientation === "horizontal" && !isLast ? (
              <span aria-hidden className={cn("h-px min-w-3 flex-1", index < clamped ? "bg-foreground" : "bg-border")} />
            ) : null}
            <span className="sr-only">
              {state === "complete" ? "(completed)" : state === "current" ? "(current step)" : "(not started)"}
            </span>
          </li>
        );
      })}
    </ol>
  );

  return (
    <nav aria-label={label} className={className}>
      {orientation === "horizontal" && currentStep ? (
        <div className="space-y-2 md:hidden">
          <div className="flex items-baseline justify-between gap-3">
            <span className="type-label text-foreground">{currentStep.label}</span>
            <span className="type-caption text-muted-foreground">
              Step <span className="type-figure">{clamped + 1}</span> of <span className="type-figure">{steps.length}</span>
            </span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${((clamped + 1) / Math.max(steps.length, 1)) * 100}%` }}
            />
          </div>
        </div>
      ) : null}
      {list}
    </nav>
  );
}
