import "server-only";
import { getPlatformSettings } from "@/server/services/settings";

/**
 * Demo-data visibility (docs/ARCHITECTURE.md §17). While `features.demoMode`
 * is on, public listings include the labelled demo entities; when it is off,
 * every public listing and search excludes them.
 */

export async function getDemoVisibility(): Promise<{ demoMode: boolean }> {
  const settings = await getPlatformSettings();
  return { demoMode: settings.features.demoMode };
}

/**
 * Filter fragment for public listing and search queries: `{}` while demo mode
 * is on, `{ isDemo: false }` when it is off. Spread it into the query filter:
 * `{ status: "OPEN", ...demoFilter(demoMode) }`.
 */
export function demoFilter(demoMode: boolean): { isDemo?: false } {
  return demoMode ? {} : { isDemo: false };
}
