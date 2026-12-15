import "server-only";
import { memoizeWithTtl } from "@/server/cache";
import { countListedFreelancersByRealm, countListedJobsByRealm } from "@/server/services/marketplace/realm";
import { showDemoDisclosures } from "@/server/services/settings/demo";
import { PUBLIC_STATS_TTL_MS } from "./job-stats";

/**
 * Which sample-content disclosure the site shows (docs/ARCHITECTURE.md §17).
 * "most" while seeded samples outnumber genuine records among the open public
 * jobs or among the listed freelancer profiles; "some" once genuine listings
 * lead in both. The wording follows the data, so it stays true as genuine
 * activity replaces the samples.
 */
export type SampleShare = "most" | "some";

const SAMPLE_SHARE_CACHE_KEY = "public:sample-share";

/**
 * The current share, cached for 60 seconds per server instance under
 * "public:*" (cleared with the other public aggregations by
 * `invalidatePublicStatsCache`).
 */
export function getSampleShare(): Promise<SampleShare> {
  return memoizeWithTtl(SAMPLE_SHARE_CACHE_KEY, PUBLIC_STATS_TTL_MS, async () => {
    const [jobs, freelancers] = await Promise.all([countListedJobsByRealm(), countListedFreelancersByRealm()]);
    return jobs.sample > jobs.genuine || freelancers.sample > freelancers.genuine ? "most" : "some";
  });
}

/**
 * The disclosure variant to render, or null while the disclosures are off
 * (`showDemoDisclosures`: "Show demo data" off, or no completed sample batch).
 */
export async function getSampleDisclosure(): Promise<SampleShare | null> {
  if (!(await showDemoDisclosures())) return null;
  return getSampleShare();
}
