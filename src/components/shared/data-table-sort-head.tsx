"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from "lucide-react";
import { TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type SortDirection = "asc" | "desc";

export interface DataTableSortHeadProps {
  label: string;
  sortKey: string;
  /** Direction applied when the column is first selected. */
  defaultDirection?: SortDirection;
  align?: "left" | "right" | "center";
  className?: string;
}

/** Sortable column header. Sorting lives in the URL (`?sort=<key>&dir=asc|desc`) and resets `page`. */
export function DataTableSortHead({ label, sortKey, defaultDirection = "asc", align = "left", className }: DataTableSortHeadProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const active = searchParams.get("sort") === sortKey;
  const direction: SortDirection | null = active ? (searchParams.get("dir") === "desc" ? "desc" : "asc") : null;
  const nextDirection: SortDirection = active ? (direction === "asc" ? "desc" : "asc") : defaultDirection;

  const params = new URLSearchParams(searchParams.toString());
  params.set("sort", sortKey);
  params.set("dir", nextDirection);
  params.delete("page");
  const href = `${pathname}?${params.toString()}` as Route;

  const Icon = direction === "asc" ? ArrowUpIcon : direction === "desc" ? ArrowDownIcon : ChevronsUpDownIcon;
  return (
    <TableHead
      aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none"}
      className={cn(align === "right" && "text-right", align === "center" && "text-center", className)}
    >
      <Link
        href={href}
        scroll={false}
        replace
        className={cn(
          "-mx-1 inline-flex items-center gap-1 rounded-sm px-1 py-0.5 hover:text-foreground",
          active && "text-foreground",
          align === "right" && "flex-row-reverse",
        )}
      >
        {label}
        <Icon aria-hidden className={cn("size-3", !active && "opacity-50")} />
        <span className="sr-only">
          {direction ? `, sorted ${direction === "asc" ? "ascending" : "descending"}. ` : ". "}
          Sort {nextDirection === "asc" ? "ascending" : "descending"}
        </span>
      </Link>
    </TableHead>
  );
}
