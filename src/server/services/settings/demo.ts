import "server-only";
import { invalidateCache, memoizeWithTtl } from "@/server/cache";
import { connectDB } from "@/server/db/connect";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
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

const DEMO_DATA_CACHE_KEY = "demo:present";
const DEMO_DATA_TTL_MS = 60_000;

/**
 * The database holds demo data: at least one completed demo batch (§17). One
 * `exists` query on the small demoMetadata collection, cached for a minute per
 * server instance; seeding, generating and resetting clear it
 * (`invalidateDemoDataPresence`).
 */
export function hasDemoData(): Promise<boolean> {
  return memoizeWithTtl(DEMO_DATA_CACHE_KEY, DEMO_DATA_TTL_MS, async () => {
    await connectDB();
    return (await DemoMetadataModel.exists({ status: "COMPLETE" })) !== null;
  });
}

export function invalidateDemoDataPresence(): void {
  invalidateCache(DEMO_DATA_CACHE_KEY);
}

/**
 * Whether the demo disclosures render (the DemoEnvironmentBanner, the
 * sample-listing notes on /pricing, /membership and the onboarding membership
 * step, the demo-data text on /about and /terms): only while demo mode is on
 * AND the database actually holds demo data. A production database that never
 * had demo data shows none of them even if "Show demo data" was left on.
 */
export async function showDemoDisclosures(): Promise<boolean> {
  const { demoMode } = await getDemoVisibility();
  return demoMode && (await hasDemoData());
}
