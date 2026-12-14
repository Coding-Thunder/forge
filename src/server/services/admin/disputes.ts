import "server-only";
import type { QueryFilter } from "mongoose";
import {
  CONTRACT_STATUS_LABELS,
  DISPUTE_OUTCOME_LABELS,
  DISPUTE_STATUSES,
  type ContractStatus,
  type ContractType,
  type DisputeOutcome,
  type DisputeReason,
  type DisputeStatus,
  type MilestonePaymentStatus,
  type MilestoneStatus,
  type PaymentMode,
} from "@/lib/domain/enums";
import type { PageParams, Paginated } from "@/lib/pagination";
import type { DataRealmFilter } from "@/lib/validation/admin";
import { searchParamEnum, type SearchParamsRecord } from "@/lib/validation/common";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel } from "@/server/db/pagination";
import { NotFoundError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { ContractModel } from "@/server/models/contract";
import { DisputeModel, type DisputeAttrs } from "@/server/models/dispute";
import { MilestoneModel } from "@/server/models/milestone";
import {
  assertAdminPermission,
  loadUserRefs,
  parseDataRealm,
  realmFilter,
  userRefOrMissing,
  type AdminUserRefDTO,
  type AdminViewer,
} from "./shared";

/**
 * Dispute queue and detail for the admin console (F8, admin.disputes.manage).
 * Reads only: moving a dispute under review, notes and resolutions go through
 * F5's dispute service (`src/server/services/disputes/service.ts`).
 */

/** "open" (OPEN or UNDER_REVIEW, oldest first) unless a status is chosen. */
export type AdminDisputeStatusFilter = DisputeStatus | "open" | "all";

export interface AdminDisputeFilters {
  status: AdminDisputeStatusFilter;
  realm: DataRealmFilter;
}

export function parseAdminDisputeFilters(query: SearchParamsRecord): AdminDisputeFilters {
  return {
    status: searchParamEnum(query.status, [...DISPUTE_STATUSES, "all"] as const) ?? "open",
    realm: parseDataRealm(query.data),
  };
}

export interface AdminDisputeListItemDTO {
  id: string;
  status: DisputeStatus;
  reason: DisputeReason;
  contract: { id: string; title: string; status: ContractStatus | null };
  raisedBy: AdminUserRefDTO | null;
  against: AdminUserRefDTO | null;
  evidenceCount: number;
  notesCount: number;
  outcome: DisputeOutcome | null;
  createdAt: string;
  updatedAt: string;
  isDemo: boolean;
}

export async function listAdminDisputes(
  viewer: AdminViewer,
  filters: AdminDisputeFilters,
  params: PageParams,
): Promise<Paginated<AdminDisputeListItemDTO>> {
  assertAdminPermission(viewer, "admin.disputes.manage");
  await connectDB();
  const query: QueryFilter<DisputeAttrs> = { ...realmFilter(filters.realm) };
  if (filters.status === "open") query.status = { $in: ["OPEN", "UNDER_REVIEW"] };
  else if (filters.status !== "all") query.status = filters.status;
  const page = await paginateModel(DisputeModel, query, {
    params,
    sort: filters.status === "open" ? { createdAt: 1 } : { createdAt: -1 },
    projection: { description: 0 },
    map: (dispute) => dispute,
  });
  const [users, contracts] = await Promise.all([
    loadUserRefs(page.items.flatMap((dispute) => [dispute.raisedBy, dispute.against])),
    ContractModel.find({ _id: { $in: page.items.map((dispute) => dispute.contract) } })
      .select({ title: 1, status: 1 })
      .lean(),
  ]);
  const contractById = new Map(contracts.map((contract) => [contract._id.toHexString(), contract]));
  return {
    ...page,
    items: page.items.map((dispute) => {
      const contract = contractById.get(dispute.contract.toHexString());
      return {
        id: dispute._id.toHexString(),
        status: dispute.status,
        reason: dispute.reason,
        contract: {
          id: dispute.contract.toHexString(),
          title: contract?.title ?? "Contract",
          status: contract?.status ?? null,
        },
        raisedBy: userRefOrMissing(users, dispute.raisedBy),
        against: userRefOrMissing(users, dispute.against),
        evidenceCount: dispute.evidence?.length ?? 0,
        notesCount: dispute.notes?.length ?? 0,
        outcome: dispute.resolution?.outcome ?? null,
        createdAt: toIso(dispute.createdAt),
        updatedAt: toIso(dispute.updatedAt),
        isDemo: Boolean(dispute.isDemo),
      };
    }),
  };
}

export interface AdminDisputeEvidenceDTO {
  fileId: string;
  url: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface AdminDisputeMilestoneDTO {
  id: string;
  order: number;
  title: string;
  amount: number;
  status: MilestoneStatus;
  paymentStatus: MilestonePaymentStatus;
  dueDate: string | null;
  disputed: boolean;
}

export interface AdminDisputeTimelineItemDTO {
  id: string;
  title: string;
  description: string | null;
  at: string;
  kind: "dispute" | "contract" | "note" | "resolution";
}

export interface AdminDisputeDetailDTO {
  id: string;
  status: DisputeStatus;
  reason: DisputeReason;
  description: string;
  raisedBy: AdminUserRefDTO | null;
  against: AdminUserRefDTO | null;
  evidence: AdminDisputeEvidenceDTO[];
  notes: Array<{ body: string; by: AdminUserRefDTO | null; at: string }>;
  resolution: { outcome: DisputeOutcome; note: string; by: AdminUserRefDTO | null; at: string } | null;
  contract: {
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
  };
  milestones: AdminDisputeMilestoneDTO[];
  timeline: AdminDisputeTimelineItemDTO[];
  createdAt: string;
  isDemo: boolean;
}

const DISPUTE_AUDIT_TITLES: Record<string, string> = {
  "dispute.opened": "Dispute opened",
  "dispute.evidence_added": "Evidence added",
  "dispute.under_review": "Moved under review",
  "dispute.note_added": "Internal note added",
  "dispute.resolved": "Dispute resolved",
};

export async function getAdminDispute(viewer: AdminViewer, disputeId: string): Promise<AdminDisputeDetailDTO> {
  assertAdminPermission(viewer, "admin.disputes.manage");
  if (!isObjectIdString(disputeId)) throw new NotFoundError("Dispute not found.");
  await connectDB();
  const dispute = await DisputeModel.findById(toObjectId(disputeId)).lean();
  if (!dispute) throw new NotFoundError("Dispute not found.");
  const [contract, milestones, auditDocs] = await Promise.all([
    ContractModel.findById(dispute.contract).lean(),
    MilestoneModel.find({ contract: dispute.contract }).sort({ order: 1 }).lean(),
    AuditLogModel.find({ targetType: "dispute", targetId: dispute._id.toHexString() }).sort({ createdAt: 1 }).limit(100).lean(),
  ]);
  if (!contract) throw new NotFoundError("The contract of this dispute no longer exists.");
  const users = await loadUserRefs([
    dispute.raisedBy,
    dispute.against,
    contract.client,
    contract.freelancer,
    dispute.resolution?.by,
    ...dispute.notes.map((note) => note.by),
    ...auditDocs.map((doc) => doc.actor),
  ]);
  const nameOf = (id: Parameters<typeof userRefOrMissing>[1]) => userRefOrMissing(users, id)?.fullName ?? null;

  const timeline: AdminDisputeTimelineItemDTO[] = [
    ...(contract.statusHistory ?? []).map((entry, index) => ({
      id: `contract-${index}`,
      title: `Contract ${CONTRACT_STATUS_LABELS[entry.status].toLowerCase()}`,
      description: entry.note ?? null,
      at: toIso(entry.at),
      kind: "contract" as const,
    })),
    ...auditDocs
      .filter((doc) => doc.action !== "dispute.resolved" && doc.action !== "dispute.note_added")
      .map((doc) => ({
        id: doc._id.toHexString(),
        title: DISPUTE_AUDIT_TITLES[doc.action] ?? doc.action,
        description: nameOf(doc.actor) ? `By ${nameOf(doc.actor)}` : null,
        at: toIso(doc.createdAt),
        kind: "dispute" as const,
      })),
    ...dispute.notes.map((note, index) => ({
      id: `note-${index}`,
      title: "Internal note",
      description: `${nameOf(note.by) ?? "FORGE team"}: ${note.body}`,
      at: toIso(note.at),
      kind: "note" as const,
    })),
    ...(dispute.resolution
      ? [
          {
            id: "resolution",
            title: `Resolved: ${DISPUTE_OUTCOME_LABELS[dispute.resolution.outcome]}`,
            description: dispute.resolution.note,
            at: toIso(dispute.resolution.at),
            kind: "resolution" as const,
          },
        ]
      : []),
  ];
  if (!auditDocs.some((doc) => doc.action === "dispute.opened")) {
    timeline.push({
      id: "opened",
      title: "Dispute opened",
      description: nameOf(dispute.raisedBy) ? `By ${nameOf(dispute.raisedBy)}` : null,
      at: toIso(dispute.createdAt),
      kind: "dispute",
    });
  }
  timeline.sort((left, right) => right.at.localeCompare(left.at));

  return {
    id: dispute._id.toHexString(),
    status: dispute.status,
    reason: dispute.reason,
    description: dispute.description,
    raisedBy: userRefOrMissing(users, dispute.raisedBy),
    against: userRefOrMissing(users, dispute.against),
    evidence: dispute.evidence.map((file) => ({
      fileId: file.file.toHexString(),
      url: file.url,
      name: file.name,
      size: file.size,
      mimeType: file.mimeType,
    })),
    notes: dispute.notes
      .map((note) => ({ body: note.body, by: userRefOrMissing(users, note.by), at: toIso(note.at) }))
      .reverse(),
    resolution: dispute.resolution
      ? {
          outcome: dispute.resolution.outcome,
          note: dispute.resolution.note,
          by: userRefOrMissing(users, dispute.resolution.by),
          at: toIso(dispute.resolution.at),
        }
      : null,
    contract: {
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
    },
    milestones: milestones.map((milestone) => ({
      id: milestone._id.toHexString(),
      order: milestone.order,
      title: milestone.title,
      amount: milestone.amount,
      status: milestone.status,
      paymentStatus: milestone.payment?.status ?? "UNPAID",
      dueDate: toIsoOrNull(milestone.dueDate),
      disputed: Boolean(dispute.milestone && dispute.milestone.equals(milestone._id)),
    })),
    timeline,
    createdAt: toIso(dispute.createdAt),
    isDemo: Boolean(dispute.isDemo),
  };
}
