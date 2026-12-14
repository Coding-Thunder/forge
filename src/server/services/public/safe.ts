import "server-only";
import { unstable_rethrow } from "next/navigation";
import { getViewer, type Viewer } from "@/server/auth/viewer";
import { logger } from "@/server/logger";

/**
 * Public pages render for visitors even when part of their data cannot be
 * loaded: each section loads through `loadSafely` and shows an error state
 * on failure instead of failing the whole page. Next.js control flow
 * (redirects, notFound) is rethrown untouched.
 */

export type Loaded<T> = { ok: true; data: T } | { ok: false };

export async function loadSafely<T>(section: string, load: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await load() };
  } catch (error) {
    unstable_rethrow(error);
    logger.error("public.section_failed", { section, error });
    return { ok: false };
  }
}

/** The signed-in viewer on a public page, or null when signed out or when the session cannot be read. */
export async function getPublicViewer(): Promise<Viewer | null> {
  const loaded = await loadSafely("viewer", getViewer);
  return loaded.ok ? loaded.data : null;
}
