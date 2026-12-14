import Link from "next/link";
import { GemIcon } from "lucide-react";
import type { ClientMembership } from "@/components/layout/client-viewer";
import { Section } from "@/components/shared/section";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatDate, formatNumber } from "@/lib/format";
import type { DashboardSection, PlanUsageDTO } from "@/server/services/dashboards/types";
import { membershipCardContent, type DashboardArea } from "./membership-card-content";

export interface MembershipCardProps {
  /** The viewer's membership, for display only (the page guard already decided access). */
  membership: ClientMembership;
  area: DashboardArea;
  usage: DashboardSection<PlanUsageDTO>;
  checkoutOpen: boolean;
  /** Support view: no renewal button. */
  readOnly?: boolean;
}

const USAGE_LABELS: Record<DashboardArea, { label: string; unit: string }> = {
  freelancer: { label: "Proposals sent this month", unit: "proposals" },
  client: { label: "Open jobs", unit: "open jobs" },
};

/** Membership status, plan and period end, with the allowance in use and a renewal link when it is due. */
export function MembershipCard({ membership, area, usage, checkoutOpen, readOnly = false }: MembershipCardProps) {
  const content = membershipCardContent(membership, area, { checkoutOpen });
  const usageCopy = USAGE_LABELS[area];
  const percent = usage.ok && usage.data.limit > 0 ? Math.min(100, Math.round((usage.data.used / usage.data.limit) * 100)) : 0;

  return (
    <Section variant="card" title="Membership">
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-strong">
            <GemIcon className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium text-foreground">{content.title}</p>
              <StatusBadge kind="membership" status={membership.status} />
            </div>
            <p className="type-caption text-muted-foreground">{content.detail}</p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="type-label text-muted-foreground">{usageCopy.label}</span>
            {usage.ok ? (
              <span className="type-figure shrink-0 font-medium text-foreground">
                {formatNumber(usage.data.used)} of {formatNumber(usage.data.limit)}
              </span>
            ) : null}
          </div>
          {usage.ok ? (
            <>
              <Progress value={percent} aria-label={`${usageCopy.label}: ${usage.data.used} of ${usage.data.limit} ${usageCopy.unit}`} className="h-1.5" />
              {usage.data.resetsAt ? (
                <p className="type-caption text-muted-foreground">Your allowance starts again on {formatDate(usage.data.resetsAt)}.</p>
              ) : null}
            </>
          ) : (
            <p className="type-caption text-muted-foreground">Your allowance could not be loaded. Refresh the page to try again.</p>
          )}
        </div>

        {content.action && !(readOnly && content.action.emphasis === "primary") ? (
          <Button asChild variant={content.action.emphasis === "primary" ? "default" : "outline"} size="sm" className="w-full sm:w-fit">
            <Link href={content.action.href}>{content.action.label}</Link>
          </Button>
        ) : null}
      </div>
    </Section>
  );
}
