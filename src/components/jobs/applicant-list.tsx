"use client";

import { useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ColumnsIcon, MailIcon, StickyNoteIcon, XIcon } from "lucide-react";
import { toRoute } from "@/components/layout/nav";
import { Money } from "@/components/shared/money";
import { RelativeTime } from "@/components/shared/relative-time";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { RatingSummary } from "@/components/proposals/rating-summary";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { COMPARE_MAX, COMPARE_MIN } from "@/lib/validation/jobs";
import type { ApplicantDTO } from "@/server/services/proposals/types";
import { useQueryHref } from "./use-query-href";

export interface ApplicantListProps {
  applicants: ApplicantDTO[];
  /** Ids currently compared (from `?compare=`), kept selected. */
  compared: string[];
  /** Show the job title on each row (the all-jobs applicant list). */
  jobTitles?: Record<string, string>;
  /** Link rows to this page's drawer (`?proposal=`) or to the job page (all-jobs list). */
  linkMode?: "drawer" | "job";
}

/**
 * The applicant rows of a job: freelancer, bid, delivery, rating, skill match
 * and status. Select two to four to compare them side by side.
 */
export function ApplicantList({ applicants, compared, jobTitles, linkMode = "drawer" }: ApplicantListProps) {
  const router = useRouter();
  const hrefWith = useQueryHref();
  const [selected, setSelected] = useState<string[]>(compared);
  const canCompare = linkMode === "drawer";

  function toggle(id: string, checked: boolean) {
    setSelected((current) => {
      if (!checked) return current.filter((value) => value !== id);
      if (current.includes(id) || current.length >= COMPARE_MAX) return current;
      return [...current, id];
    });
  }

  function proposalHref(applicant: ApplicantDTO): Route {
    if (linkMode === "job") return toRoute(`/client/jobs/${applicant.jobId}?tab=applicants&proposal=${applicant.id}`);
    return hrefWith({ proposal: applicant.id });
  }

  return (
    <div className="space-y-3">
      {canCompare ? (
        <div
          className={cn(
            "flex flex-col gap-2 rounded-lg border bg-card px-3 py-2 text-sm shadow-2xs sm:flex-row sm:items-center sm:justify-between",
            selected.length === 0 && "text-muted-foreground",
          )}
          aria-live="polite"
        >
          <p>
            {selected.length === 0
              ? `Select ${COMPARE_MIN} to ${COMPARE_MAX} proposals to compare them side by side.`
              : `${pluralize(selected.length, "proposal")} selected${selected.length >= COMPARE_MAX ? " (the most you can compare)" : ""}.`}
          </p>
          <div className="flex flex-wrap gap-2">
            {selected.length > 0 ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => setSelected([])}>
                <XIcon data-icon="inline-start" aria-hidden />
                Clear
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={selected.length < COMPARE_MIN}
              onClick={() => router.push(hrefWith({ compare: selected.join(","), proposal: null }), { scroll: true })}
            >
              <ColumnsIcon data-icon="inline-start" aria-hidden />
              Compare
            </Button>
          </div>
        </div>
      ) : null}

      <ul className="divide-y overflow-hidden rounded-lg border bg-card shadow-2xs">
        {applicants.map((applicant) => {
          const isSelected = selected.includes(applicant.id);
          const freelancer = applicant.freelancer;
          return (
            <li key={applicant.id} className={cn("flex gap-3 p-4", isSelected && "bg-primary-soft/40")}>
              {canCompare ? (
                <Checkbox
                  checked={isSelected}
                  disabled={!isSelected && selected.length >= COMPARE_MAX}
                  onCheckedChange={(checked) => toggle(applicant.id, checked === true)}
                  aria-label={`Select ${freelancer.fullName} to compare`}
                  className="mt-2.5"
                />
              ) : null}
              <UserAvatar name={freelancer.fullName} src={freelancer.avatarUrl} seed={freelancer.id} size="lg" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <Link
                      href={proposalHref(applicant)}
                      scroll={false}
                      className="font-medium text-foreground hover:underline"
                    >
                      {freelancer.fullName}
                    </Link>
                    {freelancer.headline ? <p className="line-clamp-1 text-sm text-muted-foreground">{freelancer.headline}</p> : null}
                    {jobTitles?.[applicant.jobId] ? (
                      <p className="type-caption line-clamp-1 text-muted-foreground">For {jobTitles[applicant.jobId]}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {applicant.invited ? (
                      <ToneBadge tone="neutral" hideDot>
                        <MailIcon aria-hidden className="size-3" />
                        Invited
                      </ToneBadge>
                    ) : null}
                    {applicant.hasNote ? (
                      <ToneBadge tone="neutral" hideDot>
                        <StickyNoteIcon aria-hidden className="size-3" />
                        Note
                      </ToneBadge>
                    ) : null}
                    <StatusBadge kind="proposal" status={applicant.status} />
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="type-caption text-muted-foreground">Bid</dt>
                    <dd>
                      <Money amount={applicant.bidAmount} per={applicant.bidType === "HOURLY" ? "hour" : undefined} />
                    </dd>
                  </div>
                  <div>
                    <dt className="type-caption text-muted-foreground">Delivery</dt>
                    <dd>{pluralize(applicant.deliveryDays, "day")}</dd>
                  </div>
                  <div>
                    <dt className="type-caption text-muted-foreground">Rating</dt>
                    <dd>
                      <RatingSummary ratingAvg={freelancer.ratingAvg} ratingCount={freelancer.ratingCount} />
                    </dd>
                  </div>
                  <div>
                    <dt className="type-caption text-muted-foreground">Skill match</dt>
                    <dd>
                      {applicant.skillMatch.total > 0 ? `${applicant.skillMatch.matched} of ${applicant.skillMatch.total}` : "None listed"}
                    </dd>
                  </div>
                </dl>
                <p className="line-clamp-2 text-sm text-muted-foreground">{applicant.coverLetterExcerpt}</p>
                <p className="type-caption text-muted-foreground">
                  Sent <RelativeTime date={applicant.submittedAt} />
                  {freelancer.country ? ` · ${freelancer.country}` : ""}
                  {` · ${pluralize(freelancer.jobsCompleted, "job")} completed`}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
