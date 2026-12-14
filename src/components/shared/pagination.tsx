"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface PaginationProps {
  page: number;
  totalPages: number;
  /** Total number of items, for the "Showing 21–40 of 312" summary. */
  total?: number;
  pageSize?: number;
  /** Plural noun for the summary, e.g. "jobs". */
  itemLabel?: string;
  /** Query parameter that holds the page number. */
  param?: string;
  className?: string;
}

type PageSlot = number | "gap-start" | "gap-end";

/** Page numbers to show: first, last, current ± 1, with gaps. */
export function pageSlots(page: number, totalPages: number): PageSlot[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
  const slots: PageSlot[] = [1];
  const start = Math.max(2, Math.min(page - 1, totalPages - 4));
  const end = Math.min(totalPages - 1, Math.max(page + 1, 5));
  if (start > 2) slots.push("gap-start");
  for (let value = start; value <= end; value += 1) slots.push(value);
  if (end < totalPages - 1) slots.push("gap-end");
  slots.push(totalPages);
  return slots;
}

/**
 * URL-driven pagination: links keep every other query parameter and set
 * `?page=`. Pair with `parsePageParams(searchParams)` on the page.
 */
export function Pagination({ page, totalPages, total, pageSize, itemLabel = "results", param = "page", className }: PaginationProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = Math.min(Math.max(page, 1), Math.max(totalPages, 1));

  const hrefFor = (target: number): Route => {
    const params = new URLSearchParams(searchParams.toString());
    if (target <= 1) params.delete(param);
    else params.set(param, String(target));
    const query = params.toString();
    return (query ? `${pathname}?${query}` : pathname) as Route;
  };

  const summary =
    total !== undefined && pageSize !== undefined && total > 0
      ? `Showing ${formatNumber((current - 1) * pageSize + 1)}–${formatNumber(Math.min(current * pageSize, total))} of ${formatNumber(total)} ${itemLabel}`
      : null;

  if (totalPages <= 1) {
    return summary ? <p className={cn("type-caption text-muted-foreground", className)}>{summary}</p> : null;
  }

  const linkClass = (active: boolean) =>
    cn(buttonVariants({ variant: active ? "outline" : "ghost", size: "icon-sm" }), "type-figure text-xs", active && "pointer-events-none");

  return (
    <nav aria-label="Pagination" className={cn("flex flex-col items-center gap-3 sm:flex-row sm:justify-between", className)}>
      {summary ? <p className="type-caption text-muted-foreground">{summary}</p> : <span />}
      <ul className="flex items-center gap-0.5">
        <li>
          {current > 1 ? (
            <Link href={hrefFor(current - 1)} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "pl-1.5")} rel="prev">
              <ChevronLeftIcon aria-hidden />
              <span>Previous</span>
            </Link>
          ) : (
            <span aria-disabled="true" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "pointer-events-none pl-1.5 opacity-50")}>
              <ChevronLeftIcon aria-hidden />
              <span>Previous</span>
            </span>
          )}
        </li>
        {pageSlots(current, totalPages).map((slot) =>
          typeof slot === "number" ? (
            <li key={slot} className="hidden sm:block">
              <Link
                href={hrefFor(slot)}
                aria-label={`Page ${slot}`}
                aria-current={slot === current ? "page" : undefined}
                className={linkClass(slot === current)}
              >
                {slot}
              </Link>
            </li>
          ) : (
            <li key={slot} aria-hidden className="hidden w-7 text-center text-muted-foreground sm:block">
              …
            </li>
          ),
        )}
        <li className="px-2 type-caption text-muted-foreground sm:hidden">
          Page <span className="type-figure">{current}</span> of <span className="type-figure">{totalPages}</span>
        </li>
        <li>
          {current < totalPages ? (
            <Link href={hrefFor(current + 1)} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "pr-1.5")} rel="next">
              <span>Next</span>
              <ChevronRightIcon aria-hidden />
            </Link>
          ) : (
            <span aria-disabled="true" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "pointer-events-none pr-1.5 opacity-50")}>
              <span>Next</span>
              <ChevronRightIcon aria-hidden />
            </span>
          )}
        </li>
      </ul>
    </nav>
  );
}
