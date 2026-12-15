"use client";

import { useState, useTransition } from "react";
import { CircleCheckIcon, CircleXIcon, ShieldCheckIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { ToneBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { formatDateTime, formatNumber, pluralize } from "@/lib/format";
import { verifyDemoDataAction } from "@/server/actions/demo";
import type { IntegrityReport } from "@/server/seed/types";

/**
 * Runs the integrity checks of the demo data and shows the report (read-only,
 * recorded in the audit log). `production`: the database is marked production,
 * where the sample marketplace has no sample sign-in accounts.
 */
export function VerifyDemoPanel({ production = false }: { production?: boolean }) {
  const { readOnly } = useViewer();
  const [report, setReport] = useState<IntegrityReport | null>(null);
  const [isPending, startTransition] = useTransition();

  function verify() {
    startTransition(async () => {
      const result = await verifyDemoDataAction({});
      if (handleActionResult(result, { success: false })) setReport(result.data);
    });
  }

  const failed = report ? report.checks.filter((check) => !check.passed).length : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={verify} disabled={isPending || readOnly} aria-busy={isPending || undefined}>
          {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : <ShieldCheckIcon data-icon="inline-start" aria-hidden />}
          {isPending ? "Running checks" : "Run checks"}
        </Button>
        {readOnly ? <span className="type-caption text-muted-foreground">Read-only in support view</span> : null}
        {report ? (
          <ToneBadge tone={report.ok ? "success" : "danger"}>
            {report.ok
              ? `All ${formatNumber(report.checks.length)} checks passed`
              : `${formatNumber(failed)} of ${formatNumber(report.checks.length)} checks failed`}
          </ToneBadge>
        ) : null}
      </div>

      {report ? (
        <div className="space-y-3">
          <ul className="divide-y rounded-lg border">
            {report.checks.map((check) => {
              const Icon = check.passed ? CircleCheckIcon : CircleXIcon;
              return (
                <li key={check.name} className="flex items-start gap-3 p-3">
                  <Icon className={check.passed ? "mt-0.5 size-4 shrink-0 text-success" : "mt-0.5 size-4 shrink-0 text-destructive"} aria-hidden />
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium text-foreground">
                      {check.name}
                      <span className="sr-only">: {check.passed ? "passed" : "failed"}</span>
                    </p>
                    <p className="text-sm break-words text-muted-foreground">{check.details}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="type-caption text-muted-foreground">
            Checked {formatDateTime(report.checkedAt)} across {pluralize(Object.values(report.counts).reduce((sum, count) => sum + count, 0), "demo record")}{" "}
            in {formatNumber(report.durationMs / 1000, 1)} seconds.
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {production
            ? "The checks confirm that references resolve, sample and real records stay apart, statuses, counters and timestamps agree, and no sample account can sign in or holds a membership or payment record."
            : "The checks confirm that references resolve, demo and real records stay apart, statuses, counters and timestamps agree, and only the sample accounts can sign in."}
        </p>
      )}
    </div>
  );
}
