import Link from "next/link";
import type { Route } from "next";
import { StatusBadge } from "@/components/shared/status-badge";
import { PROPOSAL_STATUSES, type ProposalStatus } from "@/lib/domain/enums";
import { formatNumber } from "@/lib/format";
import type { ProposalCountsDTO } from "@/server/services/dashboards/types";

export interface ProposalStatusListProps {
  counts: ProposalCountsDTO;
  /** Where each status leads, e.g. /dashboard/applications?status=SHORTLISTED. */
  hrefFor: (status: ProposalStatus) => Route;
}

/** Every proposal status with its count, each linking to the matching list. */
export function ProposalStatusList({ counts, hrefFor }: ProposalStatusListProps) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="type-label text-muted-foreground">By status</h3>
      <ul className="flex flex-wrap gap-2">
        {PROPOSAL_STATUSES.map((status) => (
          <li key={status}>
            <Link
              href={hrefFor(status)}
              className="inline-flex items-center gap-2 rounded-md border bg-card px-2.5 py-1.5 transition-colors hover:bg-muted focus-visible:outline-2"
            >
              <StatusBadge kind="proposal" status={status} />
              <span className="type-figure font-medium text-foreground">{formatNumber(counts.byStatus[status])}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
