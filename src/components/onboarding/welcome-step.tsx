"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BriefcaseIcon, Building2Icon, CalendarClockIcon, CircleCheckIcon, FolderPlusIcon, SearchIcon, UsersIcon, type LucideIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { formatDate } from "@/lib/format";
import type { OnboardingDestination, OnboardingRole } from "@/lib/validation/onboarding";
import { PORTFOLIO_MAX_PROJECTS } from "@/lib/validation/portfolio";
import { completeOnboardingAction } from "@/server/actions/onboarding";

interface NextAction {
  destination: OnboardingDestination;
  title: string;
  body: string;
  button: string;
  icon: LucideIcon;
}

const NEXT_ACTIONS: Record<OnboardingRole, NextAction[]> = {
  FREELANCER: [
    {
      destination: "FIND_WORK",
      title: "Find work",
      body: "Browse open jobs that match your skills and send your first proposal.",
      button: "Find work",
      icon: SearchIcon,
    },
    {
      destination: "PORTFOLIO",
      title: "Add portfolio projects",
      body: `Show more of your past work. You can keep up to ${PORTFOLIO_MAX_PROJECTS} projects.`,
      button: "Add projects",
      icon: FolderPlusIcon,
    },
    {
      destination: "AVAILABILITY",
      title: "Set your availability",
      body: "Tell clients whether you can take on new work right now.",
      button: "Set availability",
      icon: CalendarClockIcon,
    },
  ],
  CLIENT: [
    {
      destination: "POST_JOB",
      title: "Post your first job",
      body: "Describe the work and budget; freelancers send proposals.",
      button: "Post a job",
      icon: BriefcaseIcon,
    },
    {
      destination: "BROWSE_FREELANCERS",
      title: "Browse freelancers",
      body: "Search by skill, rate and availability, then invite people to apply.",
      button: "Browse freelancers",
      icon: UsersIcon,
    },
    {
      destination: "COMPANY_PROFILE",
      title: "Complete your company profile",
      body: "A full profile helps freelancers decide to work with you.",
      button: "Edit company profile",
      icon: Building2Icon,
    },
  ],
};

/**
 * Step 10: the account is ready. Every button finishes onboarding
 * (`completeOnboardingAction`: completion time, welcome email and
 * notification) and then opens the chosen place; the primary one opens the
 * dashboard.
 */
export function WelcomeStep({ role, periodEnd }: { role: OnboardingRole; periodEnd: string | null }) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [isPending, startTransition] = useTransition();
  const [chosen, setChosen] = useState<OnboardingDestination | null>(null);

  const finish = (destination: OnboardingDestination) => {
    setChosen(destination);
    startTransition(async () => {
      const result = await completeOnboardingAction({ destination });
      if (handleActionResult(result, { success: "Your account is ready" })) {
        router.replace(result.data.redirectTo);
        router.refresh();
      } else {
        setChosen(null);
      }
    });
  };

  const busy = (destination: OnboardingDestination) => isPending && chosen === destination;

  return (
    <div className="space-y-6">
      <Alert variant="success">
        <CircleCheckIcon aria-hidden />
        <AlertTitle>{periodEnd ? `Your membership is active until ${formatDate(periodEnd)}` : "Your membership is active"}</AlertTitle>
        <AlertDescription>We will email you a reminder 3 days before it ends. Nothing renews automatically.</AlertDescription>
      </Alert>

      <section aria-labelledby="welcome-next" className="space-y-3">
        <h2 id="welcome-next" className="type-title-4">
          Where to start
        </h2>
        <ul className="grid gap-3 md:grid-cols-3">
          {NEXT_ACTIONS[role].map((action) => (
            <li key={action.destination} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <span className="flex size-9 items-center justify-center rounded-lg bg-primary-soft text-primary-strong">
                <action.icon aria-hidden className="size-4" />
              </span>
              <div className="flex-1 space-y-1">
                <h3 className="type-label text-foreground">{action.title}</h3>
                <p className="type-caption text-muted-foreground">{action.body}</p>
              </div>
              <Button type="button" variant="outline" size="sm" disabled={isPending || readOnly} onClick={() => finish(action.destination)}>
                {busy(action.destination) ? <Spinner data-icon="inline-start" aria-hidden /> : null}
                {action.button}
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-col gap-2 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="type-caption text-muted-foreground">Your dashboard shows what needs your attention.</p>
        <Button type="button" disabled={isPending || readOnly} aria-busy={busy("DASHBOARD") || undefined} onClick={() => finish("DASHBOARD")}>
          {busy("DASHBOARD") ? <Spinner data-icon="inline-start" aria-hidden /> : null}
          Get started
        </Button>
      </div>
    </div>
  );
}
