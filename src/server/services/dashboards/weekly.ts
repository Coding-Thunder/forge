import "server-only";
import type { Types } from "mongoose";
import { ProposalModel } from "@/server/models/proposal";
import { proposalChangesExpression, SUBMISSION_MATCH } from "./history";
import type { WeeklyCountDTO } from "./types";
import { kolkataWeekWindow, toWeeklyCounts, WEEK_MS } from "./weeks";

/**
 * Proposals sent (freelancer) or received (client) per week in India, in one
 * aggregation.
 *
 * A proposal counts in each week in which it was submitted: re-applying after
 * a withdrawal reuses the proposal (F4), so it counts again in the week of the
 * new submission. A client taking a proposal off the shortlist is not a
 * submission. A proposal counts at most once per week.
 */

export interface WeeklyProposalScope {
  party: "freelancer" | "client";
  userId: Types.ObjectId;
  isDemo: boolean;
}

interface WeekRow {
  _id: number;
  count: number;
}

export async function weeklyProposalCounts(scope: WeeklyProposalScope, now: Date): Promise<WeeklyCountDTO[]> {
  const window = kolkataWeekWindow(now);
  const inWindow = { $gte: window.start, $lt: window.end };
  const rows = await ProposalModel.aggregate<WeekRow>([
    {
      $match: {
        [scope.party]: scope.userId,
        isDemo: scope.isDemo,
        $or: [{ statusHistory: { $elemMatch: { status: "SUBMITTED", at: inWindow } } }, { createdAt: inWindow }],
      },
    },
    { $project: { change: proposalChangesExpression() } },
    { $unwind: "$change" },
    { $match: { ...SUBMISSION_MATCH, "change.at": inWindow } },
    {
      $group: {
        _id: { proposal: "$_id", week: { $floor: { $divide: [{ $subtract: ["$change.at", window.start] }, WEEK_MS] } } },
      },
    },
    { $group: { _id: "$_id.week", count: { $sum: 1 } } },
  ]);
  const counts = new Map(rows.map((row) => [Number(row._id), row.count]));
  return toWeeklyCounts(window, counts);
}
