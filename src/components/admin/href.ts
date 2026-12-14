import type { Route } from "next";

/** `/admin/users` + `{ q: "asha", page: 2 }` → "/admin/users?q=asha&page=2" (empty values dropped). */
export function adminHref(path: string, params: Record<string, string | number | null | undefined> = {}): Route {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") search.set(key, String(value));
  }
  const query = search.toString();
  return (query ? `${path}?${query}` : path) as Route;
}

/** The current search params as plain strings (first value of repeated keys). */
export function plainParams(query: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) out[key] = first;
  }
  return out;
}
