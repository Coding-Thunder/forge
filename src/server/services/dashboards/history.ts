import "server-only";

/**
 * Aggregation expressions over status histories (proposals and contracts
 * append every status change to `statusHistory`). Shared by the weekly
 * charts and the activity feed, so both count a proposal's submissions the
 * same way.
 */

/** `$statusHistory` as `[{ index, status, at, previous }]`, `previous` being the status before (null for the first). */
export function statusChangesExpression(): Record<string, unknown> {
  return {
    $map: {
      input: { $range: [0, { $size: { $ifNull: ["$statusHistory", []] } }] },
      as: "index",
      in: {
        index: "$$index",
        status: { $arrayElemAt: ["$statusHistory.status", "$$index"] },
        at: { $arrayElemAt: ["$statusHistory.at", "$$index"] },
        previous: {
          $cond: [{ $gt: ["$$index", 0] }, { $arrayElemAt: ["$statusHistory.status", { $subtract: ["$$index", 1] }] }, null],
        },
      },
    },
  };
}

/**
 * A proposal's status changes, always starting with its submission: a
 * history that does not start with SUBMITTED (or is empty) gets one at the
 * proposal's creation time, with index -1.
 */
export function proposalChangesExpression(): Record<string, unknown> {
  return {
    $let: {
      vars: { history: statusChangesExpression() },
      in: {
        $cond: [
          { $eq: [{ $arrayElemAt: ["$$history.status", 0] }, "SUBMITTED"] },
          "$$history",
          { $concatArrays: [[{ index: -1, status: "SUBMITTED", at: "$createdAt", previous: null }], "$$history"] },
        ],
      },
    },
  };
}

/**
 * On an unwound `change`: the proposal was (re)submitted. SUBMITTED after
 * SHORTLISTED is a client taking it off the shortlist, not a submission.
 */
export const SUBMISSION_MATCH = { "change.status": "SUBMITTED", "change.previous": { $ne: "SHORTLISTED" } } as const;
