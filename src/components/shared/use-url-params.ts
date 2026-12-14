"use client";

import { useCallback, useTransition } from "react";
import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type ParamUpdates = Record<string, string | null | undefined>;

/**
 * Updates query parameters in place (router.replace, no scroll), dropping
 * empty values and resetting `page` unless it is part of the update.
 */
export function useUrlParams() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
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
        router.replace(href, { scroll: false });
      });
    },
    [pathname, router, searchParams],
  );

  return { searchParams, setParams, isPending };
}
