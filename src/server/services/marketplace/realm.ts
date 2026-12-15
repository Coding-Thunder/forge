import "server-only";
import type { PipelineStage } from "mongoose";
import { connectDB } from "@/server/db/connect";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel } from "@/server/models/job";
import { directoryProfileFilter, listingStages } from "./freelancers";
import { publicJobBaseFilter } from "./listing";

/**
 * Marketplace inventory by data realm (docs/ARCHITECTURE.md §17): genuine
 * records (`isDemo` false or missing) and seeded samples (`isDemo` true),
 * counted with the same listing rules the public pages use (§8, §18) but
 * without the demo-mode rule, so the counts describe what is in the
 * database, not what one visitor sees. The two numbers are never summed.
 */

/** Genuine and sample counts, kept apart. */
export interface RealmSplit {
  genuine: number;
  sample: number;
}

/** Rows grouped by `{ $eq: ["$isDemo", true] }` as a RealmSplit (true is sample, anything else genuine). */
export function toRealmSplit(rows: readonly { _id: boolean | null; count: number }[]): RealmSplit {
  const split: RealmSplit = { genuine: 0, sample: 0 };
  for (const row of rows) {
    if (row._id === true) split.sample += row.count;
    else split.genuine += row.count;
  }
  return split;
}

/** `$group` stage that splits documents by realm. */
export const REALM_GROUP_STAGE = {
  $group: { _id: { $eq: ["$isDemo", true] }, count: { $sum: 1 } },
} as const satisfies PipelineStage;

/** Jobs that pass the §8 public listing rule (open, public, not removed, not deleted), by realm. */
export async function countListedJobsByRealm(): Promise<RealmSplit> {
  await connectDB();
  const rows = await JobModel.aggregate<{ _id: boolean | null; count: number }>([
    { $match: publicJobBaseFilter() },
    REALM_GROUP_STAGE,
  ]);
  return toRealmSplit(rows);
}

/**
 * Profiles that pass the directory rule (§8) and the membership listing rule
 * (§18), by realm: the profiles /freelancers lists while demo mode is on.
 */
export async function countListedFreelancersByRealm(): Promise<RealmSplit> {
  await connectDB();
  const rows = await FreelancerProfileModel.aggregate<{ _id: boolean | null; count: number }>([
    { $match: directoryProfileFilter(true) },
    ...listingStages(),
    REALM_GROUP_STAGE,
  ]);
  return toRealmSplit(rows);
}
