import "server-only";
import type { Default__v, Model, ProjectionType, QueryFilter, Require_id, SortOrder } from "mongoose";
import { pageSkip, paginated, type PageParams, type Paginated } from "@/lib/pagination";
import { connectDB } from "@/server/db/connect";

/** A lean (plain object) document of a model whose raw shape is `TRaw`. */
export type LeanDocument<TRaw> = Default__v<Require_id<TRaw>>;

/** Sort specification; `{ $meta: "textScore" }` sorts `$text` searches by relevance. */
export type SortSpec = Record<string, SortOrder | { $meta: "textScore" }>;

export interface PaginateOptions<TRaw, D> {
  params: PageParams;
  sort: SortSpec;
  projection?: ProjectionType<TRaw>;
  /** Maps each lean document to the DTO returned to callers. */
  map: (doc: LeanDocument<TRaw>) => D;
}

/** Appends `_id` (same direction as the first key) so equal sort values page deterministically. */
function withTieBreaker(sort: SortSpec): SortSpec {
  if ("_id" in sort) return sort;
  const first = Object.values(sort).find((value) => typeof value !== "object");
  const descending = first === -1 || first === "desc" || first === "descending";
  return { ...sort, _id: descending ? -1 : 1 };
}

/**
 * Offset pagination over one collection: counts the matches and reads the
 * requested page in parallel, as lean documents mapped through `map`.
 *
 * A page past the end returns no items (with the real `total` and
 * `totalPages`), so the caller can link back to the last page.
 */
export async function paginateModel<TRaw, D>(
  model: Model<TRaw>,
  filter: QueryFilter<TRaw>,
  options: PaginateOptions<TRaw, D>,
): Promise<Paginated<D>> {
  await connectDB();
  const { params, sort, projection, map } = options;
  const [total, docs] = await Promise.all([
    model.countDocuments(filter),
    model
      .find(filter, projection ?? null)
      .sort(withTieBreaker(sort))
      .skip(pageSkip(params))
      .limit(params.pageSize)
      .lean<LeanDocument<TRaw>[]>(),
  ]);
  return paginated(docs.map(map), total, params);
}
