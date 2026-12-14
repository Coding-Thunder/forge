import Link from "next/link";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { toRoute } from "@/components/layout/nav";
import type { OnboardingProgressStep, OnboardingStepStatus } from "@/lib/validation/onboarding";
import { cn } from "@/lib/utils";

const STATUS_TEXT: Record<OnboardingStepStatus, string> = {
  complete: "done",
  current: "current step",
  available: "saved, continue here",
  upcoming: "not started",
};

function Marker({ position, status }: { position: number; status: OnboardingStepStatus }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium ring-1 transition-colors",
        status === "complete" && "bg-foreground text-background ring-foreground",
        status === "current" && "bg-primary text-primary-foreground ring-primary",
        status === "available" && "bg-primary-soft text-primary-strong ring-primary/60",
        status === "upcoming" && "bg-card text-muted-foreground ring-border",
      )}
    >
      {status === "complete" ? <CheckIcon className="size-3.5" /> : <span className="type-figure">{position}</span>}
    </span>
  );
}

/**
 * The wizard's progress (F3): a row of numbered markers (completed and saved
 * steps are links, never steps beyond the saved one) and a list of every
 * step with its title and one-line description.
 */
export function OnboardingStepper({ steps }: { steps: OnboardingProgressStep[] }) {
  return (
    <nav aria-label="Setup progress" className="space-y-3">
      <ol className="flex items-center">
        {steps.map((step, index) => {
          const label = `Step ${index + 1}: ${step.title}, ${STATUS_TEXT[step.status]}`;
          const marker = <Marker position={index + 1} status={step.status} />;
          return (
            <li
              key={step.step}
              aria-current={step.status === "current" ? "step" : undefined}
              className={cn("flex items-center", index < steps.length - 1 && "flex-1")}
            >
              {step.path ? (
                <Link href={toRoute(step.path)} aria-label={label} title={step.title} className="rounded-full">
                  {marker}
                </Link>
              ) : (
                <span role="img" aria-label={label} title={step.title}>
                  {marker}
                </span>
              )}
              {index < steps.length - 1 ? (
                <span aria-hidden className={cn("mx-1 h-px flex-1", step.status === "complete" ? "bg-foreground" : "bg-border")} />
              ) : null}
            </li>
          );
        })}
      </ol>
      <details className="group rounded-lg border bg-card">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 type-label text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          <span>All steps</span>
          <ChevronDownIcon aria-hidden className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <ol className="grid gap-3 border-t px-3 py-3 sm:grid-cols-2">
          {steps.map((step, index) => (
            <li key={step.step} className="flex gap-2.5">
              <Marker position={index + 1} status={step.status} />
              <span className="min-w-0">
                {step.path ? (
                  <Link href={toRoute(step.path)} className="type-label text-foreground underline-offset-4 hover:underline">
                    {step.title}
                  </Link>
                ) : (
                  <span className={cn("type-label", step.status === "upcoming" ? "text-muted-foreground" : "text-foreground")}>
                    {step.title}
                  </span>
                )}
                <span className="block type-caption text-muted-foreground">{step.description}</span>
                <span className="sr-only">{STATUS_TEXT[step.status]}</span>
              </span>
            </li>
          ))}
        </ol>
      </details>
    </nav>
  );
}
