"use client";

import { useCallback, useOptimistic, useTransition } from "react";
import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type ParamUpdates = Record<string, string | null | undefined>;

/**
 * Updates query parameters in place (router.replace, no scroll), dropping
 * empty values and resetting `page` unless it is part of the update.
 *
 * The returned `searchParams` take the update at once (useOptimistic) while
 * the server renders the new URL: a ticked filter shows as ticked on the
 * same frame, and a second change through the same hook made before the page
 * arrives builds on the first instead of on the old URL. They follow the real
 * URL again when the navigation finishes.
 */
export function useUrlParams() {
  const router = useRouter();
  const pathname = usePathname();
  const urlParams = useSearchParams();
  const [searchParams, setOptimisticParams] = useOptimistic<URLSearchParams>(urlParams);
  const [isPending, startTransition] = useTransition();

  const setParams = useCallback(
    (updates: ParamUpdates, options: { resetPage?: boolean } = {}) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === undefined || value === "") params.delete(key);
        else params.set(key, value);
      }
      if ((options.resetPage ?? true) && !("page" in updates)) params.delete("page");
      const query = params.toString();
      const href = (query ? `${pathname}?${query}` : pathname) as Route;
      startTransition(() => {
        setOptimisticParams(params);
        router.replace(href, { scroll: false });
      });
    },
    [pathname, router, searchParams, setOptimisticParams],
  );

  return { searchParams, setParams, isPending };
}
