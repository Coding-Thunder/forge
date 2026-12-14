import type { FilterDefinition, FilterOption } from "@/components/shared/filter-bar";
import { DATA_REALM_ALL_LABEL, DATA_REALM_OPTIONS } from "@/lib/validation/admin";

/** Options for a FilterBar select from an enum's values and its label map. */
export function enumOptions<T extends string>(values: readonly T[], labels: Record<T, string>): FilterOption[] {
  return values.map((value) => ({ value, label: labels[value] }));
}

/** `?data=` select on admin lists: real records by default, demo or both on request (§17). */
export const DATA_REALM_FILTER: FilterDefinition = {
  type: "select",
  param: "data",
  label: "Records",
  options: DATA_REALM_OPTIONS.map((option) => ({ value: option.value, label: option.label })),
  allLabel: DATA_REALM_ALL_LABEL,
};

/** True when any of the given query params is set (the list is filtered). */
export function hasFilters(query: Record<string, string | string[] | undefined>, params: readonly string[]): boolean {
  return params.some((param) => {
    const value = query[param];
    return Array.isArray(value) ? value.length > 0 : Boolean(value);
  });
}
