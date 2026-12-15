import "server-only";
import type { QueryFilter } from "mongoose";
import {
  CONTACT_STATUSES,
  REPORT_REASONS,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
  type AccountStatus,
  type ContactStatus,
  type ContactTopic,
  type JobStatus,
  type ModerationStatus,
  type ProposalStatus,
  type ReportReason,
  type ReportStatus,
  type ReportTargetType,
  type Role,
} from "@/lib/domain/enums";
import type { PageParams, Paginated } from "@/lib/pagination";
import type { DataRealmFilter, ReportOutcome } from "@/lib/validation/admin";
import { isObjectIdLike, searchParamEnum, type SearchParamsRecord } from "@/lib/validation/common";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel, type LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { ContactMessageModel, type ContactMessageAttrs } from "@/server/models/contact-message";
import { JobModel } from "@/server/models/job";
import { MessageModel } from "@/server/models/message";
import { ProposalModel } from "@/server/models/proposal";
import { ReportModel, type ReportAttrs } from "@/server/models/report";
import { ReviewModel } from "@/server/models/review";
import { UserModel } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { assertSameDataRealm } from "@/server/security/demo-guard";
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
 * Reports and contact messages (F8, admin.reports.manage). Each report shows
 * a preview of what was reported; message content is shown only to roles with
 * support.view_messages (Super Admins), everyone else sees who sent it.
 * Handling a report records the outcome and a note, is audited, and tells the
 * reporter it was reviewed.
 */

type LeanReport = LeanDocument<ReportAttrs>;

const EXCERPT_LENGTH = 240;

function excerpt(text: string | null | undefined): string | null {
  if (!text) return null;
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > EXCERPT_LENGTH ? `${clean.slice(0, EXCERPT_LENGTH - 1)}…` : clean;
}

export interface AdminReportFilters {
  status?: ReportStatus;
  targetType?: ReportTargetType;
  reason?: ReportReason;
  realm: DataRealmFilter;
}

export function parseAdminReportFilters(query: SearchParamsRecord): AdminReportFilters {
  return {
    status: searchParamEnum(query.status, REPORT_STATUSES),
    targetType: searchParamEnum(query.target, REPORT_TARGET_TYPES),
    reason: searchParamEnum(query.reason, REPORT_REASONS),
    realm: parseDataRealm(query.data),
  };
}

export type ReportTargetPreviewDTO =
  | {
      type: "USER";
      user: { id: string; fullName: string; email: string; role: Role | null; status: AccountStatus; isDemo: boolean } | null;
    }
  | {
      type: "JOB";
      job: {
        id: string;
        title: string;
        slug: string;
        status: JobStatus;
        moderationStatus: ModerationStatus;
        client: AdminUserRefDTO | null;
        isDemo: boolean;
      } | null;
    }
  | {
      type: "PROPOSAL";
      proposal: { id: string; status: ProposalStatus; jobId: string; jobTitle: string; freelancer: AdminUserRefDTO | null; excerpt: string | null } | null;
    }
  | {
      type: "MESSAGE";
      message: { id: string; sender: AdminUserRefDTO | null; sentAt: string; deleted: boolean; excerpt: string | null; contentHidden: boolean } | null;
    }
  | {
      type: "REVIEW";
      review: {
        id: string;
        rating: number;
        excerpt: string | null;
        reviewer: AdminUserRefDTO | null;
        reviewee: AdminUserRefDTO | null;
        removed: boolean;
        isDemo: boolean;
      } | null;
    };

export interface AdminReportListItemDTO {
  id: string;
  status: ReportStatus;
  reason: ReportReason;
  details: string | null;
  targetType: ReportTargetType;
  targetId: string;
  target: ReportTargetPreviewDTO;
  reporter: AdminUserRefDTO | null;
  handledBy: AdminUserRefDTO | null;
  handledAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  isDemo: boolean;
}

function idsFor(reports: LeanReport[], type: ReportTargetType) {
  return reports
    .filter((report) => report.targetType === type && isObjectIdLike(report.targetId))
    .map((report) => toObjectId(report.targetId.toLowerCase()));
}

async function loadPreviews(reports: LeanReport[], canViewMessages: boolean) {
  const [users, jobs, proposals, messages, reviews] = await Promise.all([
    UserModel.find({ _id: { $in: idsFor(reports, "USER") } })
      .select({ fullName: 1, email: 1, role: 1, status: 1, isDemo: 1 })
      .lean(),
    JobModel.find({ _id: { $in: idsFor(reports, "JOB") } })
      .select({ title: 1, slug: 1, status: 1, moderation: 1, client: 1, isDemo: 1 })
      .lean(),
    ProposalModel.find({ _id: { $in: idsFor(reports, "PROPOSAL") } })
      .select({ status: 1, job: 1, freelancer: 1, coverLetter: 1 })
      .lean(),
    MessageModel.find({ _id: { $in: idsFor(reports, "MESSAGE") } })
      .select({ sender: 1, body: 1, createdAt: 1, deletedAt: 1 })
      .lean(),
    ReviewModel.find({ _id: { $in: idsFor(reports, "REVIEW") } })
      .select({ rating: 1, comment: 1, reviewer: 1, reviewee: 1, deletedAt: 1, isDemo: 1 })
      .lean(),
  ]);
  const proposalJobs = await JobModel.find({ _id: { $in: proposals.map((proposal) => proposal.job) } })
    .select({ title: 1 })
    .lean();
  const refs = await loadUserRefs([
    ...reports.flatMap((report) => [report.reporter, report.handledBy]),
    ...jobs.map((job) => job.client),
    ...proposals.map((proposal) => proposal.freelancer),
    ...messages.map((message) => message.sender),
    ...reviews.flatMap((review) => [review.reviewer, review.reviewee]),
  ]);
  const byId = <T extends { _id: { toHexString(): string } }>(docs: T[]) => new Map(docs.map((doc) => [doc._id.toHexString(), doc]));
  const userById = byId(users);
  const jobById = byId(jobs);
  const proposalById = byId(proposals);
  const messageById = byId(messages);
  const reviewById = byId(reviews);
  const jobTitles = new Map(proposalJobs.map((job) => [job._id.toHexString(), job.title]));

  const preview = (report: LeanReport): ReportTargetPreviewDTO => {
    const key = report.targetId.toLowerCase();
    switch (report.targetType) {
      case "USER": {
        const user = userById.get(key);
        return {
          type: "USER",
          user: user
            ? {
                id: key,
                fullName: user.fullName,
                email: user.email,
                role: user.role ?? null,
                status: user.status,
                isDemo: Boolean(user.isDemo),
              }
            : null,
        };
      }
      case "JOB": {
        const job = jobById.get(key);
        return {
          type: "JOB",
          job: job
            ? {
                id: key,
                title: job.title,
                slug: job.slug,
                status: job.status,
                moderationStatus: job.moderation?.status ?? "OK",
                client: userRefOrMissing(refs, job.client),
                isDemo: Boolean(job.isDemo),
              }
            : null,
        };
      }
      case "PROPOSAL": {
        const proposal = proposalById.get(key);
        return {
          type: "PROPOSAL",
          proposal: proposal
            ? {
                id: key,
                status: proposal.status,
                jobId: proposal.job.toHexString(),
                jobTitle: jobTitles.get(proposal.job.toHexString()) ?? "Deleted job",
                freelancer: userRefOrMissing(refs, proposal.freelancer),
                excerpt: excerpt(proposal.coverLetter),
              }
            : null,
        };
      }
      case "MESSAGE": {
        const message = messageById.get(key);
        return {
          type: "MESSAGE",
          message: message
            ? {
                id: key,
                sender: userRefOrMissing(refs, message.sender),
                sentAt: toIso(message.createdAt),
                deleted: Boolean(message.deletedAt),
                excerpt: canViewMessages ? excerpt(message.body) : null,
                contentHidden: !canViewMessages,
              }
            : null,
        };
      }
      case "REVIEW": {
        const review = reviewById.get(key);
        return {
          type: "REVIEW",
          review: review
            ? {
                id: key,
                rating: review.rating,
                excerpt: excerpt(review.comment),
                reviewer: userRefOrMissing(refs, review.reviewer),
                reviewee: userRefOrMissing(refs, review.reviewee),
                removed: Boolean(review.deletedAt),
                isDemo: Boolean(review.isDemo),
              }
            : null,
        };
      }
    }
  };
  return { preview, refs };
}

export async function listAdminReports(
  viewer: AdminViewer,
  filters: AdminReportFilters,
  params: PageParams,
): Promise<Paginated<AdminReportListItemDTO>> {
  assertAdminPermission(viewer, "admin.reports.manage");
  await connectDB();
  const query: QueryFilter<ReportAttrs> = { ...realmFilter(filters.realm) };
  if (filters.status) query.status = filters.status;
  if (filters.targetType) query.targetType = filters.targetType;
  if (filters.reason) query.reason = filters.reason;
  const openFirst = filters.status === "OPEN";
  const page = await paginateModel(ReportModel, query, {
    params,
    sort: openFirst ? { createdAt: 1 } : { createdAt: -1 },
    map: (report) => report,
  });
  const { preview, refs } = await loadPreviews(page.items, can(viewer.role, "support.view_messages"));
  return {
    ...page,
    items: page.items.map((report) => ({
      id: report._id.toHexString(),
      status: report.status,
      reason: report.reason,
      details: report.details ?? null,
      targetType: report.targetType,
      targetId: report.targetId,
      target: preview(report),
      reporter: userRefOrMissing(refs, report.reporter),
      handledBy: userRefOrMissing(refs, report.handledBy),
      handledAt: toIsoOrNull(report.handledAt),
      resolutionNote: report.resolutionNote ?? null,
      createdAt: toIso(report.createdAt),
      isDemo: Boolean(report.isDemo),
    })),
  };
}

export async function countOpenReports(viewer: AdminViewer): Promise<{ reports: number; contactMessages: number }> {
  assertAdminPermission(viewer, "admin.reports.manage");
  await connectDB();
  const [reports, contactMessages] = await Promise.all([
    ReportModel.countDocuments({ status: "OPEN", isDemo: false }),
    ContactMessageModel.countDocuments({ status: "NEW" }),
  ]);
  return { reports, contactMessages };
}

const REPORT_AUDIT: Record<ReportOutcome, string> = { ACTIONED: "report.actioned", DISMISSED: "report.dismissed" };

export async function handleReport(
  actor: Actor,
  input: { reportId: string; outcome: ReportOutcome; note: string },
): Promise<{ status: ReportStatus }> {
  if (!can(actor.role, "admin.reports.manage")) throw new ForbiddenError();
  if (!isObjectIdString(input.reportId)) throw new NotFoundError("Report not found.");
  await connectDB();
  const report = await ReportModel.findById(toObjectId(input.reportId)).lean<LeanReport>();
  if (!report) throw new NotFoundError("Report not found.");
  assertSameDataRealm(actor, { isDemo: Boolean(report.isDemo) });
  if (report.status !== "OPEN") throw new ConflictError("This report was already handled.");
  const note = input.note.trim();
  const reportId = report._id.toHexString();

  await withTransaction(async (session) => {
    const updated = await ReportModel.findOneAndUpdate(
      { _id: report._id, status: "OPEN" },
      {
        $set: {
          status: input.outcome,
          handledBy: toObjectId(actor.id),
          handledAt: new Date(),
          resolutionNote: note,
        },
      },
      { returnDocument: "after", session },
    ).lean<LeanReport>();
    if (!updated) throw new ConflictError("This report was already handled.");
    await recordAudit({
      actor,
      action: REPORT_AUDIT[input.outcome],
      targetType: "report",
      targetId: reportId,
      targetUserId: report.targetType === "USER" && isObjectIdLike(report.targetId) ? report.targetId.toLowerCase() : undefined,
      metadata: { note, targetType: report.targetType, targetId: report.targetId, reason: report.reason },
      session,
    });
    await notify({
      userId: report.reporter.toHexString(),
      type: "SYSTEM",
      title: "We reviewed your report",
      body:
        input.outcome === "ACTIONED"
          ? "Thank you for your report. The FORGE team reviewed it and took action."
          : "Thank you for your report. The FORGE team reviewed it and found no action was needed.",
      email: false,
      session,
    });
  });
  return { status: input.outcome };
}

// Contact messages ---------------------------------------------------------------------------------

export interface AdminContactMessageDTO {
  id: string;
  name: string;
  email: string;
  topic: ContactTopic;
  message: string;
  status: ContactStatus;
  handledBy: AdminUserRefDTO | null;
  createdAt: string;
  updatedAt: string;
}

export function parseContactStatusFilter(query: SearchParamsRecord): ContactStatus | undefined {
  return searchParamEnum(query.status, CONTACT_STATUSES);
}

export async function listContactMessages(
  viewer: AdminViewer,
  status: ContactStatus | undefined,
  params: PageParams,
): Promise<Paginated<AdminContactMessageDTO>> {
  assertAdminPermission(viewer, "admin.reports.manage");
  await connectDB();
  const query: QueryFilter<ContactMessageAttrs> = status ? { status } : {};
  const page = await paginateModel(ContactMessageModel, query, {
    params,
    sort: status === "NEW" ? { createdAt: 1 } : { createdAt: -1 },
    projection: { ip: 0 },
    map: (message) => message,
  });
  const refs = await loadUserRefs(page.items.map((message) => message.handledBy));
  return {
    ...page,
    items: page.items.map((message) => ({
      id: message._id.toHexString(),
      name: message.name,
      email: message.email,
      topic: message.topic,
      message: message.message,
      status: message.status,
      handledBy: userRefOrMissing(refs, message.handledBy),
      createdAt: toIso(message.createdAt),
      updatedAt: toIso(message.updatedAt),
    })),
  };
}

export async function markContactMessageHandled(actor: Actor, messageId: string): Promise<void> {
  if (!can(actor.role, "admin.reports.manage")) throw new ForbiddenError();
  if (!isObjectIdString(messageId)) throw new NotFoundError("Message not found.");
  await connectDB();
  const existing = await ContactMessageModel.findById(toObjectId(messageId)).select({ status: 1, topic: 1 }).lean();
  if (!existing) throw new NotFoundError("Message not found.");
  if (existing.status === "HANDLED") throw new ConflictError("This message is already marked as handled.");
  await withTransaction(async (session) => {
    const updated = await ContactMessageModel.findOneAndUpdate(
      { _id: existing._id, status: "NEW" },
      { $set: { status: "HANDLED", handledBy: toObjectId(actor.id) } },
      { returnDocument: "after", session },
    ).lean();
    if (!updated) throw new ConflictError("This message is already marked as handled.");
    await recordAudit({
      actor,
      action: "contact.handled",
      targetType: "contactMessage",
      targetId: existing._id.toHexString(),
      metadata: { topic: existing.topic },
      session,
    });
  });
}
