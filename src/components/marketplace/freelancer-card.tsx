import Link from "next/link";
import type { ReactNode } from "react";
import { Money } from "@/components/shared/money";
import { SampleBadge } from "@/components/shared/sample-badge";
import { StatusBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { cn } from "@/lib/utils";
import type { FreelancerCardDTO } from "@/server/services/marketplace/types";
import { jobsCompletedLabel } from "./labels";
import { RatingSummary } from "./rating-summary";
import { SkillList } from "./skill-list";

export interface FreelancerCardProps {
  freelancer: FreelancerCardDTO;
  /** A control shown at the top right; it stays clickable above the card link. */
  action?: ReactNode;
  className?: string;
}

/**
 * A freelancer in a listing (docs/ARCHITECTURE.md §22). Server-safe: no
 * client-only hooks. Links to the profile; no paid badges (§18). A sample
 * profile carries the "Sample" label next to the name (§17), outside the
 * heading so the card's name stays the person's name, and keeps its rating,
 * rate and completed work.
 */
export function FreelancerCard({ freelancer, action, className }: FreelancerCardProps) {
  const titleId = `freelancer-card-${freelancer.id}`;
  const completed = jobsCompletedLabel(freelancer.jobsCompleted);
  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        "relative flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-2xs transition-colors hover:border-foreground/25 has-[a:focus-visible]:border-foreground/40",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <UserAvatar name={freelancer.fullName} src={freelancer.avatarUrl} seed={freelancer.id} size="lg" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <h3 id={titleId} className="type-title-4 min-w-0 truncate text-foreground">
              <Link
                href={`/freelancers/${freelancer.username}`}
                className="rounded-sm outline-none after:absolute after:inset-0 after:rounded-lg after:content-[''] hover:underline focus-visible:underline"
              >
                {freelancer.fullName}
              </Link>
            </h3>
            {/* Above the card link, so its tooltip shows on hover. */}
            {freelancer.isDemo ? <SampleBadge className="relative z-10" /> : null}
          </div>
          <p className="line-clamp-2 text-sm break-words text-muted-foreground">{freelancer.headline}</p>
        </div>
        {action ? <div className="relative z-10 shrink-0">{action}</div> : null}
      </div>

      <SkillList skills={freelancer.skills} max={6} />

      <dl className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
        <div>
          <dt className="sr-only">Hourly rate</dt>
          <dd>
            <Money amount={freelancer.hourlyRate} per="hour" />
          </dd>
        </div>
        <div>
          <dt className="sr-only">Rating</dt>
          <dd>
            <RatingSummary ratingAvg={freelancer.ratingAvg} ratingCount={freelancer.ratingCount} />
          </dd>
        </div>
        {completed ? (
          <div>
            <dt className="sr-only">Completed work</dt>
            <dd className="text-muted-foreground">{completed}</dd>
          </div>
        ) : null}
        {freelancer.country ? (
          <div>
            <dt className="sr-only">Country</dt>
            <dd className="text-muted-foreground">{freelancer.country}</dd>
          </div>
        ) : null}
        {/* Always on its own left-aligned row, so the chip sits in the same place on every card. */}
        <div className="basis-full">
          <dt className="sr-only">Availability</dt>
          <dd>
            <StatusBadge kind="availability" status={freelancer.availability} />
          </dd>
        </div>
      </dl>
    </article>
  );
}
