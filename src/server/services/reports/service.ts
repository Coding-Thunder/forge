import "server-only";
import type { Types } from "mongoose";
import type { ReportTargetType } from "@/lib/domain/enums";
import type { Paginated } from "@/lib/pagination";
import { REPORTS_PER_DAY, type CreateReportValues, type ListMyReportsParams } from "@/lib/validation/reports";
import { can } from "@/server/auth/rbac";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel, type LeanDocument } from "@/server/db/pagination";
import { ConflictError, EmailNotVerifiedError, ForbiddenError, NotFoundError } from "@/server/errors";
import { ConversationModel } from "@/server/models/conversation";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { JobModel } from "@/server/models/job";
import { MessageModel } from "@/server/models/message";
import { ProposalModel } from "@/server/models/proposal";
import { ReportModel, type ReportAttrs } from "@/server/models/report";
import { ReviewModel } from "@/server/models/review";
import { UserModel } from "@/server/models/user";
import { assertSameDataRealm } from "@/server/security/demo-guard";
import { assertRateLimit } from "@/server/security/rate-limit";
import type { MyReportDTO } from "./types";

/**
 * Reports (F5, docs/ARCHITECTURE.md §8 reports): a member flags a user, job,
 * proposal, message or review for the moderation team. Handling the reports
 * is F8's (admin).
 *
 * Rules: the target must exist and be something the reporter can see; nobody
 * reports themselves or their own content; one OPEN report per reporter and
 * target (a unique partial index backs the check); at most
 * `REPORTS_PER_DAY` new reports per member per day. Reporters are never
 * told who else reported, and the reported member is not notified.
 */

type LeanReport = LeanDocument<ReportAttrs>;

export const DUPLICATE_REPORT_MESSAGE = "You have already reported this. Our team will review it.";
const SELF_REPORT_MESSAGE = "You can't report yourself or your own content.";
const DAY_SEC = 24 * 60 * 60;

function targetNotFound(): NotFoundError {
  return new NotFoundError("We couldn't find what you are trying to report.");
}

interface ReportTarget {
  /** The member the target belongs to (for the self-report check). */
  ownerId: Types.ObjectId | null;
  isDemo: boolean;
  /** Normalised id stored on the report. */
  targetId: string;
}

function asObjectId(targetId: string): Types.ObjectId {
  if (!isObjectIdString(targetId)) throw targetNotFound();
  return toObjectId(targetId);
}

async function resolveUserTarget(id: Types.ObjectId): Promise<ReportTarget> {
  const user = await UserModel.findById(id).select({ role: 1, status: 1, deletedAt: 1, isDemo: 1 }).lean();
  if (!user || user.deletedAt || user.status !== "ACTIVE" || (user.role !== "CLIENT" && user.role !== "FREELANCER")) {
    throw targetNotFound();
  }
  return { ownerId: user._id, isDemo: Boolean(user.isDemo), targetId: user._id.toHexString() };
}

async function resolveJobTarget(id: Types.ObjectId, reporter: Types.ObjectId): Promise<ReportTarget> {
  const job = await JobModel.findById(id)
    .select({ client: 1, status: 1, visibility: 1, moderation: 1, deletedAt: 1, isDemo: 1 })
    .lean();
  if (!job || job.deletedAt) throw targetNotFound();
  const result = { ownerId: job.client, isDemo: Boolean(job.isDemo), targetId: job._id.toHexString() };
  if (job.client.equals(reporter)) return result;
  if (job.status === "DRAFT" || job.moderation?.status === "REMOVED") throw targetNotFound();
  if (job.visibility === "PUBLIC") return result;
  const [applied, invited] = await Promise.all([
    ProposalModel.exists({ job: job._id, freelancer: reporter }),
    JobInvitationModel.exists({ job: job._id, freelancer: reporter }),
  ]);
  if (!applied && !invited) throw targetNotFound();
  return result;
}

async function resolveProposalTarget(id: Types.ObjectId, reporter: Types.ObjectId): Promise<ReportTarget> {
  const proposal = await ProposalModel.findById(id).select({ client: 1, freelancer: 1, isDemo: 1 }).lean();
  // Only the client who received a proposal can see it (and the freelancer who sent it).
  if (!proposal || (!proposal.client.equals(reporter) && !proposal.freelancer.equals(reporter))) throw targetNotFound();
  return { ownerId: proposal.freelancer, isDemo: Boolean(proposal.isDemo), targetId: proposal._id.toHexString() };
}

async function resolveMessageTarget(id: Types.ObjectId, reporter: Types.ObjectId): Promise<ReportTarget> {
  const message = await MessageModel.findById(id).select({ conversation: 1, sender: 1, kind: 1, deletedAt: 1, isDemo: 1 }).lean();
  if (!message || message.deletedAt || message.kind !== "USER") throw targetNotFound();
  const participant = await ConversationModel.exists({ _id: message.conversation, participants: reporter });
  if (!participant) throw targetNotFound();
  return { ownerId: message.sender, isDemo: Boolean(message.isDemo), targetId: message._id.toHexString() };
}

async function resolveReviewTarget(id: Types.ObjectId): Promise<ReportTarget> {
  const review = await ReviewModel.findById(id).select({ reviewer: 1, deletedAt: 1, isDemo: 1 }).lean();
  if (!review || review.deletedAt) throw targetNotFound();
  return { ownerId: review.reviewer, isDemo: Boolean(review.isDemo), targetId: review._id.toHexString() };
}

async function resolveTarget(type: ReportTargetType, targetId: string, reporter: Types.ObjectId): Promise<ReportTarget> {
  const id = asObjectId(targetId);
  switch (type) {
    case "USER":
      return resolveUserTarget(id);
    case "JOB":
      return resolveJobTarget(id, reporter);
    case "PROPOSAL":
      return resolveProposalTarget(id, reporter);
    case "MESSAGE":
      return resolveMessageTarget(id, reporter);
    case "REVIEW":
      return resolveReviewTarget(id);
  }
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

export async function createReport(actor: Actor, input: CreateReportValues): Promise<{ reportId: string }> {
  if (!can(actor.role, "report.create")) throw new ForbiddenError("Only members can report content.");
  if (!actor.emailVerified) throw new EmailNotVerifiedError();
  await connectDB();
  const reporter = toObjectId(actor.id);
  const target = await resolveTarget(input.targetType, input.targetId, reporter);
  if (target.ownerId?.equals(reporter)) throw new ForbiddenError(SELF_REPORT_MESSAGE);
  assertSameDataRealm(actor, target);

  const duplicate = await ReportModel.exists({
    reporter,
    targetType: input.targetType,
    targetId: target.targetId,
    status: "OPEN",
  });
  if (duplicate) throw new ConflictError(DUPLICATE_REPORT_MESSAGE);

  await assertRateLimit(`reports.create:user:${actor.id}`, { limit: REPORTS_PER_DAY, windowSec: DAY_SEC });
  try {
    const report = await ReportModel.create({
      reporter,
      targetType: input.targetType,
      targetId: target.targetId,
      reason: input.reason,
      details: input.details,
      status: "OPEN",
      isDemo: actor.isDemo,
    });
    return { reportId: report._id.toHexString() };
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new ConflictError(DUPLICATE_REPORT_MESSAGE);
    throw error;
  }
}

function toMyReportDTO(report: LeanReport): MyReportDTO {
  return {
    id: report._id.toHexString(),
    targetType: report.targetType,
    targetId: report.targetId,
    reason: report.reason,
    details: report.details ?? null,
    status: report.status,
    createdAt: toIso(report.createdAt),
    handledAt: toIsoOrNull(report.handledAt ?? null),
  };
}

/** The reports the viewer sent, newest first (never anyone else's). */
export async function listMyReports(viewer: Pick<Viewer, "id">, params: ListMyReportsParams): Promise<Paginated<MyReportDTO>> {
  if (!isObjectIdString(viewer.id)) throw new NotFoundError();
  return paginateModel(ReportModel, { reporter: toObjectId(viewer.id) }, {
    params,
    sort: { createdAt: -1 },
    projection: { reporter: 1, targetType: 1, targetId: 1, reason: 1, details: 1, status: 1, createdAt: 1, handledAt: 1 },
    map: toMyReportDTO,
  });
}
