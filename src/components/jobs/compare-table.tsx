import type { Route } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { XIcon } from "lucide-react";
import { RatingSummary } from "@/components/proposals/rating-summary";
import { Money } from "@/components/shared/money";
import { StatusBadge } from "@/components/shared/status-badge";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { formatNumber, pluralize } from "@/lib/format";
import type { ApplicantDTO } from "@/server/services/proposals/types";

export interface CompareTableProps {
  applicants: ApplicantDTO[];
  /** Link that opens one proposal's drawer. */
  hrefFor: (applicantId: string) => Route;
  exitHref: Route;
}

interface CompareRow {
  label: string;
  cell: (applicant: ApplicantDTO) => ReactNode;
}

const ROWS: CompareRow[] = [
  { label: "Status", cell: (applicant) => <StatusBadge kind="proposal" status={applicant.status} /> },
  {
    label: "Bid",
    cell: (applicant) => <Money amount={applicant.bidAmount} per={applicant.bidType === "HOURLY" ? "hour" : undefined} />,
  },
  { label: "Delivery", cell: (applicant) => pluralize(applicant.deliveryDays, "day") },
  {
    label: "Rating",
    cell: (applicant) => <RatingSummary ratingAvg={applicant.freelancer.ratingAvg} ratingCount={applicant.freelancer.ratingCount} />,
  },
  { label: "Jobs completed", cell: (applicant) => formatNumber(applicant.freelancer.jobsCompleted) },
  {
    label: "Skill match",
    cell: (applicant) =>
      applicant.skillMatch.total > 0 ? (
        <div className="space-y-1">
          <p>
            {applicant.skillMatch.matched} of {applicant.skillMatch.total} job skills
          </p>
          {applicant.skillMatch.names.length > 0 ? (
            <p className="type-caption text-muted-foreground">{applicant.skillMatch.names.join(", ")}</p>
          ) : null}
        </div>
      ) : (
        "None listed"
      ),
  },
  { label: "Cover letter", cell: (applicant) => <p className="text-sm text-muted-foreground">{applicant.coverLetterExcerpt}</p> },
];

/** Two to four proposals side by side. Scrolls sideways inside its frame on small screens. */
export function CompareTable({ applicants, hrefFor, exitHref }: CompareTableProps) {
  return (
    <section aria-labelledby="compare-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="compare-heading" className="type-title-4">
          Comparing {applicants.length} proposals
        </h2>
        <Button asChild variant="ghost" size="sm">
          <Link href={exitHref} scroll={false}>
            <XIcon data-icon="inline-start" aria-hidden />
            Close comparison
          </Link>
        </Button>
      </div>
      {/* `relative`: the table's screen-reader-only labels stay inside this scroll area instead of widening the page. */}
      <div className="relative overflow-x-auto rounded-lg border bg-card shadow-2xs">
        <table className="w-full min-w-[40rem] table-fixed border-collapse text-sm">
          <caption className="sr-only">Proposals compared side by side</caption>
          <colgroup>
            <col className="w-32" />
            {applicants.map((applicant) => (
              <col key={applicant.id} />
            ))}
          </colgroup>
          <thead>
            <tr className="border-b bg-muted/50">
              <th scope="col" className="p-3 text-left font-medium text-muted-foreground">
                <span className="sr-only">Detail</span>
              </th>
              {applicants.map((applicant) => (
                <th key={applicant.id} scope="col" className="p-3 text-left align-top font-normal">
                  <div className="flex items-start gap-2">
                    <UserAvatar name={applicant.freelancer.fullName} src={applicant.freelancer.avatarUrl} seed={applicant.freelancer.id} />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{applicant.freelancer.fullName}</p>
                      {applicant.freelancer.headline ? (
                        <p className="type-caption line-clamp-2 text-muted-foreground">{applicant.freelancer.headline}</p>
                      ) : null}
                    </div>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.label} className="border-b last:border-b-0">
                <th scope="row" className="p-3 text-left align-top font-medium text-muted-foreground">
                  {row.label}
                </th>
                {applicants.map((applicant) => (
                  <td key={applicant.id} className="p-3 align-top break-words">
                    {row.cell(applicant)}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row" className="p-3 text-left align-top font-medium text-muted-foreground">
                <span className="sr-only">Open</span>
              </th>
              {applicants.map((applicant) => (
                <td key={applicant.id} className="p-3">
                  <Button asChild variant="outline" size="sm">
                    <Link href={hrefFor(applicant.id)} scroll={false}>
                      View proposal
                      <span className="sr-only"> from {applicant.freelancer.fullName}</span>
                    </Link>
                  </Button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
