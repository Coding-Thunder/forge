import "server-only";
import type { Model, PipelineStage } from "mongoose";
import { JobModel } from "@/server/models/job";
import { UserModel } from "@/server/models/user";
import { scopeMatch, type AnalyticsScope } from "./shared";

/**
 * What "genuine" means in the admin console (docs/ARCHITECTURE.md §17, owner
 * decision 2026-12-15): a record whose own `isDemo` is false AND whose
 * referenced accounts and jobs are all genuine too. Sample records share the
 * database with genuine ones; the realm guards stop cross-realm writes, but a
 * single cross-realm record (a bug or a manual edit) must still never be
 * counted as genuine activity.
 *
 * Jobs, proposals, contracts and memberships are counted with these checks.
 * Accounts reference nothing; money, payment records and the moderation
 * queues follow their own flag, so real money and open work are never
 * hidden. The sample scope counts `isDemo: true` records.
 */

export interface GenuineReferences {
  /** Top-level fields holding a `users` id. */
  users: readonly string[];
  /** Top-level fields holding a `jobs` id. */
  jobs?: readonly string[];
}

/** A job: its client. */
export const JOB_REFERENCES = { users: ["client"] } as const satisfies GenuineReferences;
/** A proposal: the freelancer, the job's client and the job. */
export const PROPOSAL_REFERENCES = { users: ["freelancer", "client"], jobs: ["job"] } as const satisfies GenuineReferences;
/** A contract: both parties and the job. */
export const CONTRACT_REFERENCES = { users: ["client", "freelancer"], jobs: ["job"] } as const satisfies GenuineReferences;
/** A membership: its member. */
export const SUBSCRIPTION_REFERENCES = { users: ["user"] } as const satisfies GenuineReferences;

/**
 * Stages that keep only documents whose referenced accounts and jobs are all
 * genuine: one `$lookup` per field (the referenced document, only if its
 * `isDemo` is false), then a `$match` that requires every lookup to have found
 * it. The lookup fields are removed again.
 */
export function genuineReferencesStages(refs: GenuineReferences): PipelineStage[] {
  const lookups = [
    ...refs.users.map((field) => ({ field, from: UserModel.collection.collectionName })),
    ...(refs.jobs ?? []).map((field) => ({ field, from: JobModel.collection.collectionName })),
  ];
  if (lookups.length === 0) return [];
  return [
    ...lookups.map(
      ({ field, from }): PipelineStage => ({
        $lookup: {
          from,
          localField: field,
          foreignField: "_id",
          as: `genuine_${field}`,
          pipeline: [{ $match: { isDemo: false } }, { $project: { _id: 1 } }],
        },
      }),
    ),
    { $match: Object.fromEntries(lookups.map(({ field }) => [`genuine_${field}.0`, { $exists: true }])) },
    { $unset: lookups.map(({ field }) => `genuine_${field}`) },
  ];
}

/**
 * The first stages of an aggregation over one scope: `match` within the
 * realm, then, in the production scope, the genuine-references check.
 */
export function scopedStages(scope: AnalyticsScope, match: Record<string, unknown>, refs: GenuineReferences): PipelineStage[] {
  return [{ $match: { ...match, ...scopeMatch(scope) } }, ...(scope === "production" ? genuineReferencesStages(refs) : [])];
}

/** Documents of `model` that match `match` in the scope: the genuine ones (references checked) or the sample ones. */
export async function countScoped<T>(
  model: Model<T>,
  scope: AnalyticsScope,
  match: Record<string, unknown>,
  refs: GenuineReferences,
): Promise<number> {
  const [row] = await model.aggregate<{ count: number }>([...scopedStages(scope, match, refs), { $count: "count" }]);
  return row?.count ?? 0;
}

/** Genuine documents of `model` that match `match` (see the module comment). */
export function countGenuine<T>(model: Model<T>, match: Record<string, unknown>, refs: GenuineReferences): Promise<number> {
  return countScoped(model, "production", match, refs);
}
