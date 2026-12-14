import type * as React from "react";
import { CircleIcon, type LucideIcon } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { StatusTone } from "@/components/shared/status-badge";

export interface TimelineItem {
  id: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** ISO timestamp, shown in India time. */
  time?: string;
  icon?: LucideIcon;
  tone?: StatusTone;
}

const TONE_STYLES: Record<StatusTone, string> = {
  neutral: "bg-card text-muted-foreground ring-border",
  info: "bg-info-soft text-info ring-info/25",
  success: "bg-success-soft text-success ring-success/25",
  warning: "bg-warning-soft text-warning ring-warning/30",
  danger: "bg-destructive-soft text-destructive ring-destructive/25",
  accent: "bg-primary-soft text-primary-strong ring-primary/25",
};

/** Chronological activity (contract events, dispute history, audit trails). Oldest first unless you sort otherwise. */
export function Timeline({ items, className }: { items: TimelineItem[]; className?: string }) {
  return (
    <ol className={cn("relative space-y-5", className)}>
      {items.map((item, index) => {
        const Icon = item.icon ?? CircleIcon;
        const isLast = index === items.length - 1;
        return (
          <li key={item.id} className="relative flex gap-3">
            {isLast ? null : <span aria-hidden className="absolute top-7 bottom-[-1.25rem] left-3.5 w-px bg-border" />}
            <span
              aria-hidden
              className={cn(
                "relative z-[1] flex size-7 shrink-0 items-center justify-center rounded-full ring-1",
                TONE_STYLES[item.tone ?? "neutral"],
              )}
            >
              <Icon className={cn(item.icon ? "size-3.5" : "size-2 fill-current")} />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-col gap-x-3 gap-y-0.5 sm:flex-row sm:items-baseline sm:justify-between">
                <div className="font-medium text-foreground">{item.title}</div>
                {item.time ? (
                  <time dateTime={item.time} className="type-caption shrink-0 text-muted-foreground">
                    {formatDateTime(item.time)}
                  </time>
                ) : null}
              </div>
              {item.description ? <div className="mt-0.5 text-muted-foreground">{item.description}</div> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
