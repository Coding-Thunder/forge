import type * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { ArrowDownRightIcon, ArrowRightIcon, ArrowUpRightIcon, MinusIcon, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StatTrend {
  /** Already formatted, e.g. "12%" or "3 this week". */
  value: string;
  direction: "up" | "down" | "flat";
  /** Whether the movement is good news. Defaults to up = positive, down = negative. */
  sentiment?: "positive" | "negative" | "neutral";
  /** Short context after the value, e.g. "vs last month". */
  label?: string;
}

export interface StatCardProps {
  label: string;
  /** Pre-formatted value (wrap money in <Money>, counts in formatNumber). */
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: LucideIcon;
  trend?: StatTrend;
  /** Rendered next to the label, e.g. a "Test mode" badge (admin pages may add a DemoBadge, §17). */
  badge?: React.ReactNode;
  /** Makes the whole card a link to the detailed view. */
  href?: Route;
  className?: string;
}

const TREND_ICONS = { up: ArrowUpRightIcon, down: ArrowDownRightIcon, flat: MinusIcon } as const;

function trendTone(trend: StatTrend): string {
  const sentiment =
    trend.sentiment ?? (trend.direction === "up" ? "positive" : trend.direction === "down" ? "negative" : "neutral");
  if (sentiment === "positive") return "text-success";
  if (sentiment === "negative") return "text-destructive";
  return "text-muted-foreground";
}

/** A single headline number with its label, optional trend and link. */
export function StatCard({ label, value, hint, icon: Icon, trend, badge, href, className }: StatCardProps) {
  const TrendIcon = trend ? TREND_ICONS[trend.direction] : null;
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="type-label truncate text-muted-foreground">{label}</span>
          {badge}
        </div>
        {Icon ? (
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <Icon className="size-3.5" aria-hidden />
          </span>
        ) : null}
      </div>
      <div className="type-figure mt-1 text-[1.625rem] leading-8 font-medium text-foreground">{value}</div>
      {trend || hint ? (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 type-caption text-muted-foreground">
          {trend && TrendIcon ? (
            <span className={cn("inline-flex items-center gap-0.5 font-medium", trendTone(trend))}>
              <TrendIcon className="size-3.5" aria-hidden />
              <span>{trend.value}</span>
              {trend.label ? <span className="font-normal text-muted-foreground">{trend.label}</span> : null}
            </span>
          ) : null}
          {hint ? <span>{hint}</span> : null}
        </div>
      ) : null}
      {href ? (
        <span className="mt-3 inline-flex items-center gap-1 type-caption font-medium text-muted-foreground transition-colors group-hover/stat:text-foreground">
          View details
          <ArrowRightIcon className="size-3" aria-hidden />
        </span>
      ) : null}
    </>
  );

  const surface = "group/stat flex flex-col rounded-lg border bg-card p-4 shadow-2xs";
  if (href) {
    return (
      <Link
        href={href}
        className={cn(surface, "transition-colors hover:border-input hover:bg-muted/40 focus-visible:outline-2", className)}
      >
        {body}
      </Link>
    );
  }
  return <div className={cn(surface, className)}>{body}</div>;
}

/** Responsive grid for a row of StatCards (1 → 2 → 4 columns). The single phone column never grows past the screen: long labels truncate. */
export function StatGrid({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4", className)} {...props} />;
}
