import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRightIcon, FileTextIcon, InfoIcon, MailOpenIcon, SettingsIcon } from "lucide-react";
import { adminHref } from "@/components/admin/href";
import { toRoute } from "@/components/layout/nav";
import { MoneyRange } from "@/components/shared/money";
import { Button } from "@/components/ui/button";
import { pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { JobDetailDTO, JobViewerStateDTO } from "@/server/services/marketplace/types";
import { jobCtaState, type JobCtaViewer } from "./job-cta-state";
import { proposalCountLabel } from "./labels";
import { SAMPLE_ACCOUNT_JOB_NOTE, SAMPLE_JOB_NOTE } from "./sample-copy";
import { SaveJobButton } from "./save-job-button";

export interface JobCtaPanelProps {
  job: JobDetailDTO;
  viewerState: JobViewerStateDTO;
  viewer: JobCtaViewer;
  className?: string;
}

function Note({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn("flex gap-2 rounded-md bg-muted px-3 py-2.5 text-sm text-muted-foreground", className)}>
      <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** The job page's call to action (apply, view your proposal, manage, or why not). Server component. */
export function JobCtaPanel({ job, viewerState, viewer, className }: JobCtaPanelProps) {
  const state = jobCtaState(job, viewerState, viewer);
  const canSave = viewer.role === "FREELANCER" && !viewer.readOnly && job.isDemo === viewer.isDemo && (job.status === "OPEN" || viewerState.saved);

  return (
    <section aria-label="Apply to this job" className={cn("space-y-4 rounded-lg border bg-card p-4 shadow-2xs", className)}>
      <div className="space-y-1">
        <p className="type-caption text-muted-foreground">{job.budgetType === "HOURLY" ? "Hourly rate" : "Fixed budget"}</p>
        <MoneyRange
          min={job.budgetMin}
          max={job.budgetMax}
          per={job.budgetType === "HOURLY" ? "hour" : undefined}
          className="type-title-3"
        />
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>{proposalCountLabel(job.proposalCount)}</span>
          {job.freelancersNeeded > 1 ? <span>{pluralize(job.freelancersNeeded, "freelancer")} needed</span> : null}
        </p>
      </div>

      {viewerState.invited && state.kind !== "applied" && state.kind !== "owner" ? (
        <p className="flex gap-2 rounded-md bg-info-soft px-3 py-2.5 text-sm text-info">
          <MailOpenIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>The client invited you to apply to this job.</span>
        </p>
      ) : null}

      <div className="space-y-2">
        {state.kind === "apply" ? (
          <Button asChild size="lg" className="w-full">
            <Link href={toRoute(`/jobs/${job.slug}/apply`)}>
              Apply now
              <ArrowRightIcon data-icon="inline-end" aria-hidden />
            </Link>
          </Button>
        ) : null}
        {state.kind === "applied" ? (
          <Button asChild size="lg" className="w-full">
            <Link href={toRoute(`/dashboard/applications/${state.proposalId}`)}>
              <FileTextIcon data-icon="inline-start" aria-hidden />
              View your proposal
            </Link>
          </Button>
        ) : null}
        {state.kind === "owner" ? (
          <>
            <Note>You posted this job. Review proposals and make changes from your job page.</Note>
            <Button asChild size="lg" className="w-full">
              <Link href={toRoute(`/client/jobs/${job.id}`)}>
                <SettingsIcon data-icon="inline-start" aria-hidden />
                Manage job
              </Link>
            </Button>
          </>
        ) : null}
        {state.kind === "admin" ? (
          <>
            <Note>{"Admins can review and moderate jobs but can't apply to them."}</Note>
            <Button asChild variant="outline" className="w-full">
              <Link href={adminHref("/admin/jobs", { q: job.title.slice(0, 120), data: job.isDemo ? "demo" : null })}>Open job moderation</Link>
            </Button>
          </>
        ) : null}
        {state.kind === "client" ? (
          <>
            <Note>Only freelancer accounts can apply to jobs.</Note>
            <Button asChild variant="outline" className="w-full">
              <Link href={toRoute("/client/jobs/create")}>Post a job</Link>
            </Button>
          </>
        ) : null}
        {state.kind === "other-role" ? <Note>Only freelancer accounts can apply to jobs.</Note> : null}
        {state.kind === "demo-job" ? <Note>{SAMPLE_JOB_NOTE}</Note> : null}
        {state.kind === "demo-account" ? <Note>{SAMPLE_ACCOUNT_JOB_NOTE}</Note> : null}
        {state.kind === "closed" ? <Note>This job is no longer accepting proposals.</Note> : null}
        {state.kind === "read-only" ? <Note>Support view is read-only, so applying is turned off.</Note> : null}
        {canSave ? <SaveJobButton jobId={job.id} jobTitle={job.title} saved={viewerState.saved} variant="button" className="w-full" /> : null}
      </div>
    </section>
  );
}
