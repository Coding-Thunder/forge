import type * as React from "react";
import { cn } from "@/lib/utils";

export interface KeyValueItem {
  label: string;
  value: React.ReactNode;
  /** Small muted note under the value. */
  hint?: React.ReactNode;
}

export interface KeyValueListProps {
  items: KeyValueItem[];
  /** `rows`: label left, value right (detail sidebars). `grid`: stacked pairs in columns. */
  layout?: "rows" | "grid";
  columns?: 1 | 2 | 3;
  /** Shown instead of empty values (null, undefined, ""). */
  emptyValue?: React.ReactNode;
  className?: string;
}

const GRID_COLUMNS = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3" } as const;

function isEmpty(value: React.ReactNode): boolean {
  return value === null || value === undefined || value === "" || value === false;
}

/** Labelled facts about an entity, as a semantic description list. */
export function KeyValueList({ items, layout = "rows", columns = 1, emptyValue = "—", className }: KeyValueListProps) {
  if (layout === "grid") {
    return (
      <dl className={cn("grid gap-x-6 gap-y-4", GRID_COLUMNS[columns], className)}>
        {items.map((item) => (
          <div key={item.label} className="min-w-0 space-y-0.5">
            <dt className="type-caption text-muted-foreground">{item.label}</dt>
            <dd className="break-words text-foreground">
              {isEmpty(item.value) ? <span className="text-muted-foreground">{emptyValue}</span> : item.value}
              {item.hint ? <div className="type-caption text-muted-foreground">{item.hint}</div> : null}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <dl className={cn("divide-y", className)}>
      {items.map((item) => (
        <div key={item.label} className="flex items-start justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
          <dt className="shrink-0 text-muted-foreground">{item.label}</dt>
          <dd className="min-w-0 text-right break-words text-foreground">
            {isEmpty(item.value) ? <span className="text-muted-foreground">{emptyValue}</span> : item.value}
            {item.hint ? <div className="type-caption text-muted-foreground">{item.hint}</div> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
