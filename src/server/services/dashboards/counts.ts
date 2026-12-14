import "server-only";
import type { PipelineStage } from "mongoose";
import {
  CONTRACT_STATUSES,
  JOB_STATUSES,
  PROPOSAL_STATUSES,
  type ContractStatus,
  type JobStatus,
  type ProposalStatus,
} from "@/lib/domain/enums";
import { ContractModel } from "@/server/models/contract";
import { JobModel } from "@/server/models/job";
import { ProposalModel } from "@/server/models/proposal";
import type { ProposalCountsDTO } from "./types";

/**
 * Counts by status in one aggregation each. Statuses without documents are 0.
 * Callers pass a filter that is already scoped to the viewer and realm.
 */

type Match = PipelineStage.Match["$match"];

async function countByStatus<S extends string>(
  aggregate: (pipeline: PipelineStage[]) => Promise<{ _id: string; count: number }[]>,
  statuses: readonly S[],
  match: Match,
): Promise<Record<S, number>> {
  const rows = await aggregate([{ $match: match }, { $group: { _id: "$status", count: { $sum: 1 } } }]);
  const counts = Object.fromEntries(statuses.map((status) => [status, 0])) as Record<S, number>;
  for (const row of rows) {
    if ((statuses as readonly string[]).includes(row._id)) counts[row._id as S] += row.count;
  }
  return counts;
}

export async function proposalCounts(match: Match): Promise<ProposalCountsDTO> {
  const byStatus = await countByStatus<ProposalStatus>(
    (pipeline) => ProposalModel.aggregate<{ _id: string; count: number }>(pipeline),
    PROPOSAL_STATUSES,
    match,
  );
  const total = PROPOSAL_STATUSES.reduce((sum, status) => sum + byStatus[status], 0);
  return { total, byStatus };
}

export async function contractCounts(match: Match): Promise<Record<ContractStatus, number>> {
  return countByStatus<ContractStatus>(
    (pipeline) => ContractModel.aggregate<{ _id: string; count: number }>(pipeline),
    CONTRACT_STATUSES,
    match,
  );
}

export async function jobCounts(match: Match): Promise<Record<JobStatus, number>> {
  return countByStatus<JobStatus>((pipeline) => JobModel.aggregate<{ _id: string; count: number }>(pipeline), JOB_STATUSES, match);
}

/** Active work as the contract lists count it: ACTIVE and DISPUTED (a dispute pauses work, the contract stays open). */
export function activeContracts(counts: Record<ContractStatus, number>): number {
  return counts.ACTIVE + counts.DISPUTED;
}
