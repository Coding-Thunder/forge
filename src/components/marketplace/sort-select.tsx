"use client";

import { useUrlParams } from "@/components/shared/use-url-params";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { FilterOption } from "./filter-fields";

export interface SortSelectProps {
  options: FilterOption[];
  /** The order used when the URL has none (left out of the URL). */
  defaultValue: string;
  param?: string;
  label?: string;
  className?: string;
}

/** URL-driven sort order (`?sort=`), resetting the page. */
export function SortSelect({ options, defaultValue, param = "sort", label = "Sort by", className }: SortSelectProps) {
  const { searchParams, setParams } = useUrlParams();
  const current = searchParams.get(param);
  const value = current && options.some((option) => option.value === current) ? current : defaultValue;
  return (
    <Select value={value} onValueChange={(next) => setParams({ [param]: next === defaultValue ? null : next })}>
      <SelectTrigger aria-label={label} className={cn("min-w-44 bg-card", className)}>
        <span className="text-muted-foreground">Sort:</span>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
