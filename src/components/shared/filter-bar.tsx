"use client";

import type * as React from "react";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { SearchInput } from "@/components/shared/search-input";
import { useUrlParams } from "@/components/shared/use-url-params";
import { cn } from "@/lib/utils";

export interface FilterOption {
  value: string;
  label: string;
}

export type FilterDefinition =
  | {
      type: "select";
      param: string;
      /** Accessible name, e.g. "Category". */
      label: string;
      options: FilterOption[];
      /** Text for "no filter", e.g. "All categories". */
      allLabel: string;
    }
  | {
      type: "toggle";
      param: string;
      label: string;
      /** Value written when on (default "1"). */
      value?: string;
    };

export interface FilterBarProps {
  search?: { param?: string; placeholder?: string; label?: string };
  filters?: FilterDefinition[];
  /** Sort select writing `?sort=` (omit the default value from the URL). */
  sort?: { param?: string; label?: string; options: FilterOption[]; defaultValue: string };
  /** Extra controls on the right (e.g. a "Post a job" button). */
  children?: React.ReactNode;
  className?: string;
}

const ALL = "__all__";

/** URL-driven search, filters and sort above a list. Changing any of them resets `page`. */
export function FilterBar({ search, filters = [], sort, children, className }: FilterBarProps) {
  const { searchParams, setParams } = useUrlParams();
  const managed = [search ? (search.param ?? "q") : null, ...filters.map((filter) => filter.param)].filter(
    (param): param is string => param !== null,
  );
  const activeCount = managed.filter((param) => searchParams.get(param)).length;

  return (
    <div className={cn("flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center", className)}>
      {search ? <SearchInput param={search.param} placeholder={search.placeholder} label={search.label} className="md:max-w-xs" /> : null}
      <div className="flex flex-wrap items-center gap-2">
        {filters.map((filter) => {
          const current = searchParams.get(filter.param);
          if (filter.type === "toggle") {
            const onValue = filter.value ?? "1";
            return (
              <Toggle
                key={filter.param}
                variant="outline"
                pressed={current === onValue}
                onPressedChange={(pressed) => setParams({ [filter.param]: pressed ? onValue : null })}
                className="bg-card shadow-xs data-[state=on]:border-foreground/30 data-[state=on]:bg-secondary"
              >
                {filter.label}
              </Toggle>
            );
          }
          const known = filter.options.some((option) => option.value === current);
          return (
            <Select
              key={filter.param}
              value={current && known ? current : ALL}
              onValueChange={(value) => setParams({ [filter.param]: value === ALL ? null : value })}
            >
              <SelectTrigger aria-label={filter.label} className={cn("min-w-36", current && known && "border-foreground/30")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{filter.allLabel}</SelectItem>
                {filter.options.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          );
        })}
        {sort ? (
          <Select
            value={searchParams.get(sort.param ?? "sort") ?? sort.defaultValue}
            onValueChange={(value) => setParams({ [sort.param ?? "sort"]: value === sort.defaultValue ? null : value })}
          >
            <SelectTrigger aria-label={sort.label ?? "Sort by"} className="min-w-36">
              <span className="text-muted-foreground">Sort:</span>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {sort.options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {activeCount > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setParams(Object.fromEntries(managed.map((param) => [param, null])))}
          >
            <XIcon data-icon="inline-start" aria-hidden />
            Clear filters
          </Button>
        ) : null}
      </div>
      {children ? <div className="flex items-center gap-2 md:ml-auto">{children}</div> : null}
    </div>
  );
}
