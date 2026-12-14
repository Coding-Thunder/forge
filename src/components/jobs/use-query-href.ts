"use client";

import { useCallback } from "react";
import type { Route } from "next";
import { usePathname, useSearchParams } from "next/navigation";

/** Builds a link to the current page with some query parameters changed (null removes one). */
export function useQueryHref(): (updates: Record<string, string | null>) => Route {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  return useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === "") params.delete(key);
        else params.set(key, value);
      }
      const query = params.toString();
      return (query ? `${pathname}?${query}` : pathname) as Route;
    },
    [pathname, searchParams],
  );
}
