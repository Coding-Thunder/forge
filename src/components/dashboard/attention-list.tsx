import type * as React from "react";
import Link from "next/link";
import { ArrowRightIcon, ClipboardCheckIcon, InboxIcon, UsersRoundIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { RelativeTime } from "@/components/shared/relative-time";
import { Section } from "@/components/shared/section";
import { pluralize } from "@/lib/format";
import type { AttentionItemDTO } from "@/server/services/dashboards/types";

export interface AttentionListProps {
  items: AttentionItemDTO[];
  /** The next step when nothing is waiting (e.g. "Post a job" for a new account). */
  emptyAction?: React.ReactNode;
  /** Whether the client has posted any job, for the empty state's wording. */
  hasJobs: boolean;
}

function AttentionRow({ item }: { item: AttentionItemDTO }) {
  const milestone = item.kind === "MILESTONES_TO_REVIEW";
  const Icon = milestone ? ClipboardCheckIcon : UsersRoundIcon;
  return (
    <Link
      href={item.href}
      className="group/attention flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-warning-soft text-warning">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-foreground">
          {milestone
            ? `${pluralize(item.count, "milestone")} waiting for your review`
            : `${pluralize(item.count, "new proposal")} to review`}
        </span>
        <span className="block break-words text-muted-foreground">
          {milestone ? `${item.contractTitle} · ${item.freelancerName}` : item.jobTitle}
        </span>
        <span className="type-caption mt-0.5 block text-muted-foreground">
          {milestone ? "Submitted " : "Latest proposal "}
          <RelativeTime date={milestone ? item.oldestSubmittedAt : item.latestAt} />
        </span>
      </span>
      <span className="type-caption hidden shrink-0 items-center gap-1 self-center font-medium text-muted-foreground group-hover/attention:text-foreground sm:inline-flex">
        {milestone ? "Review work" : "Review proposals"}
        <ArrowRightIcon className="size-3" aria-hidden />
      </span>
    </Link>
  );
}

/** Milestones waiting for the client's review and jobs with proposals that need a first decision. */
export function AttentionList({ items, emptyAction, hasJobs }: AttentionListProps) {
  return (
    <Section
      variant="card"
      flush
      title="Needs your attention"
      description="Milestones waiting for your review come first, then jobs with new proposals."
    >
      {items.length === 0 ? (
        <EmptyState
          variant="plain"
          size="compact"
          icon={InboxIcon}
          title="Nothing is waiting for you"
          description={
            hasJobs
              ? "New proposals on your open jobs and milestones submitted for your review will show up here."
              : "Post a job to start receiving proposals. New proposals and milestones to review will show up here."
          }
          action={emptyAction}
        />
      ) : (
        <ul className="divide-y">
          {items.map((item) => (
            <li key={item.id}>
              <AttentionRow item={item} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
