import "server-only";
import type { QueryFilter } from "mongoose";
import {
  BUDGET_TYPES,
  CONTRACT_STATUSES,
  PAYMENT_MODES,
  PROPOSAL_STATUSES,
  type BudgetType,
  type ContractStatus,
  type ContractType,
  type PaymentMode,
  type ProposalStatus,
} from "@/lib/domain/enums";
import type { PageParams, Paginated } from "@/lib/pagination";
import type { DataRealmFilter } from "@/lib/validation/admin";
import { searchParamEnum, searchParamObjectId, searchParamText, type SearchParamsRecord } from "@/lib/validation/common";
import { connectDB } from "@/server/db/connect";
import { toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel } from "@/server/db/pagination";
import { ContractModel, type ContractAttrs } from "@/server/models/contract";
import { DisputeModel } from "@/server/models/dispute";
import { JobModel } from "@/server/models/job";
import { ProposalModel, type ProposalAttrs } from "@/server/models/proposal";
import {
  assertAdminPermission,
  containsPattern,
  loadUserRefs,
  parseDataRealm,
  realmFilter,
  userRefOrMissing,
  type AdminUserRefDTO,
  type AdminViewer,
} from "./shared";

/**
 * Read-only oversight of proposals (admin.applications.read) and contracts
 * (admin.contracts.read) for the admin console (F8). Nothing here changes
 * data; disputes are handled on /admin/disputes.
 */

// Proposals ----------------------------------------------------------------------------------

export interface AdminProposalFilters {
  status?: ProposalStatus;
  bidType?: BudgetType;
  jobId?: string;
  /** Either party (freelancer or client). */
  userId?: string;
  realm: DataRealmFilter;
}

export function parseAdminProposalFilters(query: SearchParamsRecord): AdminProposalFilters {
  return {
    status: searchParamEnum(query.status, PROPOSAL_STATUSES),
    bidType: searchParamEnum(query.bid, BUDGET_TYPES),
    jobId: searchParamObjectId(query.job),
    userId: searchParamObjectId(query.user),
    realm: parseDataRealm(query.data),
  };
}

export interface AdminProposalListItemDTO {
  id: string;
  status: ProposalStatus;
  bidAmount: number;
  bidType: BudgetType;
  deliveryDays: number;
  job: { id: string; title: string; slug: string | null };
  freelancer: AdminUserRefDTO | null;
  client: AdminUserRefDTO | null;
  invited: boolean;
  contractId: string | null;
  createdAt: string;
  isDemo: boolean;
}

export async function listAdminProposals(
  viewer: AdminViewer,
  filters: AdminProposalFilters,
  params: PageParams,
): Promise<Paginated<AdminProposalListItemDTO>> {
  assertAdminPermission(viewer, "admin.applications.read");
  await connectDB();
  const query: QueryFilter<ProposalAttrs> = { ...realmFilter(filters.realm) };
  if (filters.status) query.status = filters.status;
  if (filters.bidType) query.bidType = filters.bidType;
  if (filters.jobId) query.job = toObjectId(filters.jobId);
  if (filters.userId) {
    const user = toObjectId(filters.userId);
    query.$or = [{ freelancer: user }, { client: user }];
  }
  const page = await paginateModel(ProposalModel, query, {
    params,
    sort: { createdAt: -1 },
    projection: { coverLetter: 0, attachments: 0, statusHistory: 0, portfolioRefs: 0, clientNote: 0 },
    map: (proposal) => proposal,
  });
  const [users, jobs] = await Promise.all([
    loadUserRefs(page.items.flatMap((proposal) => [proposal.freelancer, proposal.client])),
    JobModel.find({ _id: { $in: page.items.map((proposal) => proposal.job) } })
      .select({ title: 1, slug: 1 })
      .lean(),
  ]);
  const jobById = new Map(jobs.map((job) => [job._id.toHexString(), job]));
  return {
    ...page,
    items: page.items.map((proposal) => {
      const job = jobById.get(proposal.job.toHexString());
      return {
        id: proposal._id.toHexString(),
        status: proposal.status,
        bidAmount: proposal.bidAmount,
        bidType: proposal.bidType,
        deliveryDays: proposal.deliveryDays,
        job: { id: proposal.job.toHexString(), title: job?.title ?? "Deleted job", slug: job?.slug ?? null },
        freelancer: userRefOrMissing(users, proposal.freelancer),
        client: userRefOrMissing(users, proposal.client),
        invited: Boolean(proposal.invitation),
        contractId: proposal.contract ? proposal.contract.toHexString() : null,
        createdAt: toIso(proposal.createdAt),
        isDemo: Boolean(proposal.isDemo),
      };
    }),
  };
}

// Contracts ----------------------------------------------------------------------------------

export interface AdminContractFilters {
  q?: string;
  status?: ContractStatus;
  paymentMode?: PaymentMode;
  userId?: string;
  realm: DataRealmFilter;
}

export function parseAdminContractFilters(query: SearchParamsRecord): AdminContractFilters {
  return {
    q: searchParamText(query.q, 120),
    status: searchParamEnum(query.status, CONTRACT_STATUSES),
    paymentMode: searchParamEnum(query.payments, PAYMENT_MODES),
    userId: searchParamObjectId(query.user),
    realm: parseDataRealm(query.data),
  };
}

export interface AdminContractListItemDTO {
  id: string;
  title: string;
  status: ContractStatus;
  type: ContractType;
  amount: number;
  paymentMode: PaymentMode;
  client: AdminUserRefDTO | null;
  freelancer: AdminUserRefDTO | null;
  startDate: string;
  deadline: string | null;
  completedAt: string | null;
  /** The dispute to open from this row (the latest one), if any. */
  disputeId: string | null;
  createdAt: string;
  isDemo: boolean;
}

export async function listAdminContracts(
  viewer: AdminViewer,
  filters: AdminContractFilters,
  params: PageParams,
): Promise<Paginated<AdminContractListItemDTO>> {
  assertAdminPermission(viewer, "admin.contracts.read");
  await connectDB();
  const query: QueryFilter<ContractAttrs> = { ...realmFilter(filters.realm) };
  if (filters.q) query.title = containsPattern(filters.q);
  if (filters.status) query.status = filters.status;
  if (filters.paymentMode) query.paymentMode = filters.paymentMode;
  if (filters.userId) {
    const user = toObjectId(filters.userId);
    query.$or = [{ client: user }, { freelancer: user }];
  }
  const page = await paginateModel(ContractModel, query, {
    params,
    sort: { createdAt: -1 },
    projection: { terms: 0, statusHistory: 0 },
    map: (contract) => contract,
  });
  const [users, disputes] = await Promise.all([
    loadUserRefs(page.items.flatMap((contract) => [contract.client, contract.freelancer])),
    DisputeModel.find({ contract: { $in: page.items.map((contract) => contract._id) } })
      .sort({ createdAt: -1 })
      .select({ contract: 1 })
      .lean(),
  ]);
  const disputeByContract = new Map<string, string>();
  for (const dispute of disputes) {
    const key = dispute.contract.toHexString();
    if (!disputeByContract.has(key)) disputeByContract.set(key, dispute._id.toHexString());
  }
  return {
    ...page,
    items: page.items.map((contract) => ({
      id: contract._id.toHexString(),
      title: contract.title,
      status: contract.status,
      type: contract.type,
      amount: contract.amount,
      paymentMode: contract.paymentMode,
      client: userRefOrMissing(users, contract.client),
      freelancer: userRefOrMissing(users, contract.freelancer),
      startDate: toIso(contract.startDate),
      deadline: toIsoOrNull(contract.deadline),
      completedAt: toIsoOrNull(contract.completedAt),
      disputeId: disputeByContract.get(contract._id.toHexString()) ?? null,
      createdAt: toIso(contract.createdAt),
      isDemo: Boolean(contract.isDemo),
    })),
  };
}
