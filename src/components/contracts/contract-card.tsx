import type { Route } from "next";
import Link from "next/link";
import { ArrowRightIcon, CalendarIcon } from "lucide-react";
import { Money } from "@/components/shared/money";
import { SampleBadge } from "@/components/shared/sample-badge";
import { StatusBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Progress } from "@/components/ui/progress";
import { CONTRACT_TYPE_LABELS } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ContractListItemDTO } from "@/server/services/contracts/types";

/** One contract in a list: title, other party, amount, milestone progress and what to do next. */
export function ContractCard({ contract, href, className }: { contract: ContractListItemDTO; href: Route; className?: string }) {
  const { progress } = contract;
  const percent = progress.total > 0 ? Math.round((progress.approved / progress.total) * 100) : 0;
  return (
    <article className={cn("relative rounded-lg border bg-card p-4 transition-colors hover:border-foreground/20 sm:p-5", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="type-title-sm text-foreground">
            <Link href={href} className="outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-3 focus-visible:after:ring-ring/50">
              {contract.title}
            </Link>
          </h3>
          {contract.jobTitle && contract.jobTitle !== contract.title ? (
            <p className="type-caption text-muted-foreground">For the job “{contract.jobTitle}”</p>
          ) : null}
        </div>
        <StatusBadge kind="contract" status={contract.status} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <span className="flex min-w-0 items-center gap-2">
          <UserAvatar name={contract.otherParty.fullName} src={contract.otherParty.avatarUrl} seed={contract.otherParty.id} size="sm" />
          <span className="truncate">{contract.otherParty.fullName}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <Money amount={contract.amount} per={contract.type === "HOURLY" ? "hour" : undefined} />
          <span className="text-muted-foreground">{CONTRACT_TYPE_LABELS[contract.type]}</span>
          {/* Above the card link, so its tooltip shows on hover. */}
          {contract.isDemo ? <SampleBadge className="relative z-10" /> : null}
        </span>
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <CalendarIcon className="size-3.5" aria-hidden />
          {contract.status === "COMPLETED" && contract.completedAt
            ? `Completed ${formatDate(contract.completedAt)}`
            : contract.deadline
              ? `Due ${formatDate(contract.deadline)}`
              : `From ${formatDate(contract.startDate)}`}
        </span>
      </div>

      {progress.total > 0 ? (
        <div className="mt-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {progress.approved} of {progress.total} milestones approved
              {progress.submitted > 0 ? `, ${progress.submitted} waiting for review` : ""}
            </span>
            <span className="tabular-nums">{percent}%</span>
          </div>
          <Progress value={percent} aria-label={`${percent}% of milestones approved`} />
        </div>
      ) : null}

      {contract.nextAction ? (
        <p className="mt-3 flex items-center gap-1.5 text-sm font-medium text-primary-strong">
          <ArrowRightIcon className="size-3.5" aria-hidden />
          {contract.nextAction}
        </p>
      ) : null}
    </article>
  );
}
