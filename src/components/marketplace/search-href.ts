import type { Route } from "next";
import { toRoute } from "@/components/layout/nav";

export type SearchParamsInput = Record<string, string | string[] | undefined>;

/**
 * `path` with the current query parameters, some replaced or removed
 * (`null`): e.g. the last page of the same search, or a tab that keeps the
 * filters. Isomorphic.
 */
export function hrefWithParams(path: string, params: SearchParamsInput, overrides: Record<string, string | null> = {}): Route {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key in overrides || value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) search.append(key, item);
    } else if (value !== "") {
      search.set(key, value);
    }
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return toRoute(query ? `${path}?${query}` : path);
}
