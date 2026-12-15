import { describe, expect, it } from "vitest";
import { JobModel } from "@/server/models/job";
import { genuineFirst, JOB_SORT_SPECS, publicJobFilter } from "@/server/services/marketplace/listing";
import { createJob } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";

/**
 * The jobs index behind the public listings (§8, §17): newest first with
 * genuine jobs before samples. `pnpm db:init` builds every schema index that
 * `diffIndexes()` reports missing (local databases sync, remote ones only
 * create), so a database created before the index gets it on the next run.
 */

setupTestDatabase();

const LISTING_INDEX = { status: 1, visibility: 1, isDemo: 1, publishedAt: -1, _id: -1 };

async function listingIndexName(): Promise<string | undefined> {
  const indexes = await JobModel.collection.indexes();
  return indexes.find((index) => JSON.stringify(index.key) === JSON.stringify(LISTING_INDEX))?.name;
}

describe("jobs listing index", () => {
  it("is declared on the schema, so a database without it is told to create it", async () => {
    await JobModel.init();
    const name = await listingIndexName();
    expect(name).toBeDefined();

    await JobModel.collection.dropIndex(name ?? "");
    expect(await listingIndexName()).toBeUndefined();
    expect((await JobModel.diffIndexes()).toCreate).toEqual([LISTING_INDEX]);

    await JobModel.createIndexes();
    expect(await listingIndexName()).toBe(name);
    expect(await JobModel.diffIndexes()).toEqual({ toCreate: [], toDrop: [] });
  });

  it("serves the newest public jobs, genuine first, without sorting in memory", async () => {
    await JobModel.init();
    for (const isDemo of [false, true, false, true, false, false]) await createJob({ isDemo });

    const explained: unknown = await JobModel.find(publicJobFilter(true))
      .sort(genuineFirst(JOB_SORT_SPECS.newest))
      .limit(3)
      .explain("queryPlanner");
    const plan = JSON.stringify((explained as { queryPlanner: { winningPlan: unknown } }).queryPlanner.winningPlan);
    expect(plan).toContain(`"indexName":"${await listingIndexName()}"`);
    expect(plan).not.toContain('"stage":"SORT"');
  });
});
