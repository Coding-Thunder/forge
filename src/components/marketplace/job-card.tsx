import Link from "next/link";
import type { ReactNode } from "react";
import { MoneyRange } from "@/components/shared/money";
import { RelativeTime } from "@/components/shared/relative-time";
import { SampleBadge } from "@/components/shared/sample-badge";
import { StatusBadge } from "@/components/shared/status-badge";
import { BUDGET_TYPE_LABELS, EXPERIENCE_LEVEL_LABELS, JOB_DURATION_LABELS } from "@/lib/domain/enums";
import { cn } from "@/lib/utils";
import type { JobCardDTO } from "@/server/services/marketplace/types";
import { proposalCountLabel } from "./labels";
import { RatingSummary } from "./rating-summary";
import { SkillList } from "./skill-list";

export interface JobCardProps {
  job: JobCardDTO;
  /** A control shown at the top right (e.g. the save button); it stays clickable above the card link. */
  action?: ReactNode;
  className?: string;
}

/**
 * A job in a listing (docs/ARCHITECTURE.md §22). Server-safe: no client-only
 * hooks. The whole card links to the job page. A sample job leads its caption
 * row with the "Sample" label (§17), outside the heading so the card's name
 * stays the job's title, and keeps every other detail. In a grid, give the
 * column a zero minimum (`grid-cols-1`, not an implicit column): the client
 * name is truncated rather than wrapped, so an implicit column grows to fit
 * it and widens narrow screens.
 */
export function JobCard({ job, action, className }: JobCardProps) {
  const titleId = `job-card-${job.id}`;
  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        "relative flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-2xs transition-colors hover:border-foreground/25 has-[a:focus-visible]:border-foreground/40",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="type-caption flex flex-wrap items-center gap-x-1.5 text-muted-foreground">
            {/* Above the card link, so its tooltip shows on hover. */}
            {job.isDemo ? <SampleBadge className="relative z-10" /> : null}
            <span>{BUDGET_TYPE_LABELS[job.budgetType]}</span>
            <span aria-hidden>·</span>
            <span>{EXPERIENCE_LEVEL_LABELS[job.experienceLevel]}</span>
            {job.publishedAt ? (
              <>
                <span aria-hidden>·</span>
                <span>
                  Posted <RelativeTime date={job.publishedAt} refreshMs={0} />
                </span>
              </>
            ) : null}
          </p>
          <h3 id={titleId} className="type-title-4 text-pretty break-words text-foreground">
            <Link
              href={`/jobs/${job.slug}`}
              className="rounded-sm outline-none after:absolute after:inset-0 after:rounded-lg after:content-[''] hover:underline focus-visible:underline"
            >
              {job.title}
            </Link>
          </h3>
        </div>
        {job.status !== "OPEN" ? <StatusBadge kind="job" status={job.status} className="shrink-0" /> : null}
        {action ? <div className="relative z-10 -mt-1 -mr-1 shrink-0">{action}</div> : null}
      </div>

      {job.excerpt ? <p className="line-clamp-2 text-sm break-words text-muted-foreground">{job.excerpt}</p> : null}

      <SkillList skills={job.skills} max={5} />

      <dl className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
        <div>
          <dt className="sr-only">Budget</dt>
          <dd>
            {/* Hourly rates in full, as on freelancer cards (₹1,850 – ₹2,600/hr); fixed budgets in short
                units, above the card link so the exact range shows on hover. */}
            <MoneyRange
              min={job.budgetMin}
              max={job.budgetMax}
              per={job.budgetType === "HOURLY" ? "hour" : undefined}
              compact={job.budgetType !== "HOURLY"}
              className="relative z-10"
            />
          </dd>
        </div>
        <div>
          <dt className="sr-only">Duration</dt>
          <dd className="text-muted-foreground">{JOB_DURATION_LABELS[job.duration]}</dd>
        </div>
        <div>
          <dt className="sr-only">Proposals</dt>
          <dd className="text-muted-foreground">{proposalCountLabel(job.proposalCount)}</dd>
        </div>
        {/* The client always gets its own left-aligned row, so card footers line up in a grid. */}
        <div className="flex min-w-0 basis-full items-center gap-x-2">
          <dt className="sr-only">Client</dt>
          <dd className="truncate text-muted-foreground">
            {job.client.displayName}
            {job.client.country ? `, ${job.client.country}` : ""}
          </dd>
          <dd className="shrink-0">
            <RatingSummary ratingAvg={job.client.ratingAvg} ratingCount={job.client.ratingCount} />
          </dd>
        </div>
      </dl>
    </article>
  );
}
