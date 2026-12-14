"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { formatDateTime, formatNumber } from "@/lib/format";

/** How often the page reloads its data while a batch runs. */
const REFRESH_MS = 2_000;

export interface DemoProgressProps {
  /** "Initial seed" or "Generated batch". */
  kindLabel: string;
  stage: string;
  completed: number;
  total: number;
  startedAt: string;
  /** No heartbeat for a while: the process that ran the batch stopped. */
  stale: boolean;
}

/**
 * Progress of the running seed or generate batch. While it runs the page
 * refreshes itself every two seconds; when the batch finishes this component
 * is no longer rendered and the refreshing stops.
 */
export function DemoProgress({ kindLabel, stage, completed, total, startedAt, stale }: DemoProgressProps) {
  const router = useRouter();

  useEffect(() => {
    if (stale) return undefined;
    const timer = window.setInterval(() => router.refresh(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [router, stale]);

  const percent = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : null;

  if (stale) {
    return (
      <div className="space-y-1 text-sm">
        <p className="font-medium text-foreground">{kindLabel} stopped responding</p>
        <p className="text-muted-foreground">
          It started {formatDateTime(startedAt)} and has not reported progress for more than ten minutes. The next seed, generate or
          reset marks it as failed and removes the records it wrote.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3" role="status" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="flex items-center gap-2 font-medium text-foreground">
          <Spinner aria-hidden />
          {`${kindLabel}: ${stage}`}
        </p>
        {percent !== null ? (
          <p className="type-figure text-muted-foreground">{`${formatNumber(completed)} of ${formatNumber(total)} records (${percent}%)`}</p>
        ) : null}
      </div>
      <Progress value={percent ?? 0} aria-label={`${kindLabel} progress`} />
      <p className="type-caption text-muted-foreground">{`Started ${formatDateTime(startedAt)}. This page updates on its own.`}</p>
    </div>
  );
}
