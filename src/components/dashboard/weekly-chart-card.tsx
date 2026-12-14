import type * as React from "react";
import { ChartColumnIcon } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { formatNumber, pluralize } from "@/lib/format";
import type { WeeklyCountDTO } from "@/server/services/dashboards/types";
import { WeeklyBarChart } from "./weekly-bar-chart";

export interface WeeklyChartCardProps {
  title: string;
  /** Series name for the tooltip and the table, e.g. "Proposals sent". */
  seriesLabel: string;
  weekly: WeeklyCountDTO[];
  /** "sent" or "received", for the summary line. */
  verb: string;
  empty: { title: string; description: string; action?: React.ReactNode };
  /** Shown under the chart, e.g. the proposals by status. */
  footer?: React.ReactNode;
}

/** Proposals per week over the last 8 weeks (Monday to Sunday, India time), with a table view of the same numbers. */
export function WeeklyChartCard({ title, seriesLabel, weekly, verb, empty, footer }: WeeklyChartCardProps) {
  const total = weekly.reduce((sum, week) => sum + week.count, 0);
  const thisWeek = weekly.at(-1)?.count ?? 0;
  const summary = `${pluralize(total, "proposal")} ${verb} in the last ${weekly.length} weeks, ${formatNumber(thisWeek)} this week.`;

  return (
    <Section title={title} description="Per week, Monday to Sunday (India time), over the last 8 weeks." variant="card">
      {total === 0 ? (
        <EmptyState
          variant="plain"
          size="compact"
          icon={ChartColumnIcon}
          title={empty.title}
          description={empty.description}
          action={empty.action}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <p className="type-caption text-muted-foreground">{summary}</p>
          <WeeklyBarChart
            data={weekly}
            seriesLabel={seriesLabel}
            unit={["proposal", "proposals"]}
            description={`Bar chart. ${summary} The table below lists every week.`}
          />
          <details className="group rounded-md">
            <summary className="type-caption w-fit cursor-pointer rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2">
              Show the numbers as a table
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">
                  {seriesLabel} per week
                </caption>
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th scope="col" className="py-1.5 pr-4 font-medium">
                      Week
                    </th>
                    <th scope="col" className="py-1.5 text-right font-medium">
                      {seriesLabel}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {weekly.map((week) => (
                    <tr key={week.weekStart} className="border-b last:border-b-0">
                      <td className="py-1.5 pr-4">{week.rangeLabel}</td>
                      <td className="type-figure py-1.5 text-right">{formatNumber(week.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
      {footer ? <div className="mt-4 border-t pt-4">{footer}</div> : null}
    </Section>
  );
}
