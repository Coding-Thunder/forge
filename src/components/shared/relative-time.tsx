"use client";

import { useEffect, useState } from "react";
import { formatDateTime, formatRelative, type DateInput } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface RelativeTimeProps {
  /** ISO string (from a DTO), epoch milliseconds or Date. */
  date: DateInput;
  /** Refresh interval; 0 disables live updates. */
  refreshMs?: number;
  className?: string;
}

/**
 * "3 minutes ago" that stays current while the page is open. The exact date
 * and time (India) is in the tooltip. Server and browser may differ by a few
 * seconds at render time, so hydration differences in the text are expected.
 */
export function RelativeTime({ date, refreshMs = 60_000, className }: RelativeTimeProps) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    if (refreshMs <= 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), refreshMs);
    return () => window.clearInterval(timer);
  }, [refreshMs]);

  const iso = new Date(date).toISOString();
  return (
    <time dateTime={iso} title={formatDateTime(date)} className={cn("whitespace-nowrap", className)} suppressHydrationWarning>
      {now === null ? formatRelative(date) : formatRelative(date, now)}
    </time>
  );
}
