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
const SAMPLE_JOBS_CACHE_KEY = "public:sample-jobs-listed";

/**
 * The current share, or null when no sample job or profile is listed at all
 * (every sample was retired), cached for 60 seconds per server instance under
 * "public:*" (cleared with the other public aggregations by
 * `invalidatePublicStatsCache`).
 */
export function getSampleShare(): Promise<SampleShare | null> {
  return memoizeWithTtl(SAMPLE_SHARE_CACHE_KEY, PUBLIC_STATS_TTL_MS, async () => {
    const [jobs, freelancers] = await Promise.all([countListedJobsByRealm(), countListedFreelancersByRealm()]);
    if (jobs.sample === 0 && freelancers.sample === 0) return null;
    return jobs.sample > jobs.genuine || freelancers.sample > freelancers.genuine ? "most" : "some";
  });
}

/**
 * The disclosure variant to render, or null while the disclosures are off
 * (`showDemoDisclosures`: "Show demo data" off, or no completed sample batch)
 * or no sample is listed.
 */
export async function getSampleDisclosure(): Promise<SampleShare | null> {
  if (!(await showDemoDisclosures())) return null;
  return getSampleShare();
}

/**
 * Whether any sample job is listed while the disclosures are on (§17). Find
 * work and the dashboard's recommended jobs then point a real freelancer with
 * no real matches to the samples under Most recent. Once every sample job is
 * retired they stop, even while sample profiles stay listed. Cached like the
 * share.
 */
export async function hasListedSampleJobs(): Promise<boolean> {
  if (!(await showDemoDisclosures())) return false;
  return memoizeWithTtl(SAMPLE_JOBS_CACHE_KEY, PUBLIC_STATS_TTL_MS, async () => (await countListedJobsByRealm()).sample > 0);
}
