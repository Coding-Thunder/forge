import { describe, expect, it } from "vitest";
import { parseJobSearchParams } from "@/lib/validation/marketplace";
import { moderateJobAction } from "@/server/actions/admin/jobs";
import { moderateReviewAction } from "@/server/actions/admin/reviews";
import { handleReportAction } from "@/server/actions/admin/reports";
import { ConflictError, DemoRestrictedError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContactMessageModel } from "@/server/models/contact-message";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel } from "@/server/models/job";
import { NotificationModel } from "@/server/models/notification";
import { ReportModel } from "@/server/models/report";
import { ReviewModel } from "@/server/models/review";
import { listAdminJobs, moderateJob, parseAdminJobFilters } from "@/server/services/admin/jobs";
import { moderateReview } from "@/server/services/admin/reviews";
import { listFreelancerReviews } from "@/server/services/profile/public";
import {
  countOpenReports,
  handleReport,
  listAdminReports,
  listContactMessages,
  markContactMessageHandled,
  parseAdminReportFilters,
} from "@/server/services/admin/reports";
import { listLatestJobs, searchJobs } from "@/server/services/marketplace/jobs";
import {
  actorFromUser,
  createAdminUser,
  createClientProfile,
  createContactMessage,
  createContract,
  createFreelancerProfile,
  createConversation,
  createJob,
  createMessage,
  createPlatformSettings,
  createReport,
  createReview,
  createUser,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { getRevalidatePathCalls, getRevalidatedPaths } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";

setupTestDatabase();

const PAGE = { page: 1, pageSize: 20 };

async function publicJobIds(): Promise<string[]> {
  const page = await searchJobs(null, parseJobSearchParams({}));
  return page.items.map((job) => job.id);
}

describe("job moderation", () => {
  it("removes a job from public search, tells the client and restores it on request", async () => {
    await createPlatformSettings({ features: { demoMode: false } });
    const admin = actorFromUser(await createAdminUser());
    const job = await createJob();
    const jobId = job._id.toHexString();
    expect(await publicJobIds()).toContain(jobId);

    const flagged = await moderateJob(admin, { jobId, action: "FLAG", reason: "Looks like a fee scam" });
    expect(flagged.moderationStatus).toBe("FLAGGED");
    expect(await publicJobIds()).toContain(jobId);

    const removed = await moderateJob(admin, { jobId, action: "REMOVE", reason: "Asks applicants for a registration fee" });
    expect(removed).toEqual({ jobId, slug: job.slug, moderationStatus: "REMOVED", isDemo: false });
    expect(await publicJobIds()).not.toContain(jobId);
    expect((await listLatestJobs(null, 10)).map((item) => item.id)).not.toContain(jobId);
    const stored = await JobModel.findById(jobId).lean();
    expect(stored?.moderation).toMatchObject({ status: "REMOVED", reason: "Asks applicants for a registration fee" });
    expect(stored?.moderation?.by?.toHexString()).toBe(admin.id);

    const notices = await NotificationModel.find({ user: job.client }).sort({ createdAt: 1 }).lean();
    expect(notices.map((notice) => notice.title)).toEqual(["Your job was removed"]);
    expect(notices[0]?.body).toContain("registration fee");

    await moderateJob(admin, { jobId, action: "RESTORE", reason: "Client removed the fee" });
    expect(await publicJobIds()).toContain(jobId);
    expect(await NotificationModel.countDocuments({ user: job.client, title: "Your job is visible again" })).toBe(1);

    const actions = (await AuditLogModel.find({ targetType: "job", targetId: jobId }).sort({ createdAt: 1, _id: 1 }).lean()).map(
      (entry) => entry.action,
    );
    expect(actions).toEqual(["job.flagged", "job.removed", "job.restored"]);
    const audit = await AuditLogModel.findOne({ action: "job.removed", targetId: jobId }).lean();
    expect(audit?.metadata).toMatchObject({ targetIsDemo: false });
  });

  it("refuses moves that do not apply, and sample staff accounts acting on genuine jobs", async () => {
    const admin = actorFromUser(await createAdminUser());
    const job = await createJob();
    const jobId = job._id.toHexString();
    expect(await catchError(moderateJob(admin, { jobId, action: "RESTORE", reason: "Nothing to restore" }))).toBeInstanceOf(ConflictError);
    const sampleAdmin = actorFromUser(await createAdminUser({ isDemo: true }));
    expect(await catchError(moderateJob(sampleAdmin, { jobId, action: "REMOVE", reason: "Crossing data realms" }))).toBeInstanceOf(
      DemoRestrictedError,
    );
    expect((await JobModel.findById(jobId).lean())?.moderation?.status ?? "OK").toBe("OK");
  });

  it("lets staff remove a sample job in place, without telling its sample client", async () => {
    await createPlatformSettings({ features: { demoMode: true } });
    const admin = actorFromUser(await createAdminUser());
    const sample = await createJob({ isDemo: true });
    const jobId = sample._id.toHexString();
    expect(await publicJobIds()).toContain(jobId);

    const removed = await moderateJob(admin, { jobId, action: "REMOVE", reason: "Misleading sample listing" });
    expect(removed).toEqual({ jobId, slug: sample.slug, moderationStatus: "REMOVED", isDemo: true });
    expect(await publicJobIds()).not.toContain(jobId);
    // The seeded document is changed, never deleted, so a later seed run cannot bring it back.
    expect(await JobModel.findById(jobId).lean()).toMatchObject({ isDemo: true, deletedAt: null, moderation: { status: "REMOVED" } });
    expect(await NotificationModel.countDocuments({ user: sample.client })).toBe(0);
    const audit = await AuditLogModel.findOne({ action: "job.removed", targetId: jobId }).lean();
    expect(audit?.metadata).toMatchObject({ reason: "Misleading sample listing", targetIsDemo: true });

    await moderateJob(admin, { jobId, action: "RESTORE", reason: "Listing corrected" });
    expect(await publicJobIds()).toContain(jobId);
    expect(await NotificationModel.countDocuments({ user: sample.client })).toBe(0);
  });

  it("confirms a sample job's removal through the action", async () => {
    const admin = await createPasswordUser({ role: "ADMIN" });
    const sample = await createJob({ isDemo: true });
    await signIn(admin.email);
    const result = await moderateJobAction({ jobId: sample._id.toHexString(), action: "REMOVE", reason: "Misleading sample listing" });
    expect(result).toMatchObject({ ok: true, message: "Sample job removed. It no longer appears in search." });
    expect(getRevalidatedPaths()).toEqual(expect.arrayContaining(["/admin/jobs", "/jobs", `/jobs/${sample.slug}`]));
  });

  it("lists jobs by moderation state and keeps demo jobs apart", async () => {
    const admin = actorFromUser(await createAdminUser());
    const removed = await createJob({ moderation: { status: "REMOVED", reason: "Scam", by: null, at: new Date() } });
    await createJob();
    await createJob({ isDemo: true });

    const onlyRemoved = await listAdminJobs(admin, parseAdminJobFilters({ moderation: "REMOVED" }), PAGE);
    expect(onlyRemoved.items.map((job) => job.id)).toEqual([removed._id.toHexString()]);
    expect((await listAdminJobs(admin, parseAdminJobFilters({}), PAGE)).total).toBe(2);
    expect((await listAdminJobs(admin, parseAdminJobFilters({ data: "demo" }), PAGE)).total).toBe(1);
  });

  it("revalidates the public job pages when moderated through the action", async () => {
    const admin = await createPasswordUser({ role: "ADMIN" });
    const job = await createJob();
    await signIn(admin.email);
    const result = await moderateJobAction({ jobId: job._id.toHexString(), action: "REMOVE", reason: "Duplicate listing" });
    expect(result.ok).toBe(true);
    expect(getRevalidatedPaths()).toEqual(expect.arrayContaining(["/admin/jobs", "/jobs", `/jobs/${job.slug}`]));
  });
});

describe("review moderation", () => {
  it("removes a reported review from the profile, recomputes the rating, tells the reviewer and restores it", async () => {
    const admin = actorFromUser(await createAdminUser());
    const review = await createReview({ rating: 1, comment: "Abusive text that breaks the rules." });
    await createFreelancerProfile({ user: review.reviewee, ratingAvg: 1, ratingCount: 1 });
    const reviewId = review._id.toHexString();
    const page = { page: 1, pageSize: 10 };
    expect((await listFreelancerReviews(review.reviewee, page)).items.map((item) => item.id)).toContain(reviewId);

    const removed = await moderateReview(admin, { reviewId, action: "REMOVE", reason: "Abusive language" });
    expect(removed).toMatchObject({ reviewId, removed: true });
    expect((await listFreelancerReviews(review.reviewee, page)).items.map((item) => item.id)).not.toContain(reviewId);
    const stored = await ReviewModel.findById(reviewId).lean();
    expect(stored?.deletedAt).toBeInstanceOf(Date);
    expect(stored?.moderation).toMatchObject({ reason: "Abusive language" });
    expect(stored?.moderation?.by.toHexString()).toBe(admin.id);
    expect(await FreelancerProfileModel.findOne({ user: review.reviewee }).lean()).toMatchObject({ ratingAvg: 0, ratingCount: 0 });
    const notice = await NotificationModel.findOne({ user: review.reviewer, title: "Your review was removed" }).lean();
    expect(notice?.body).toContain("Abusive language");

    expect(await catchError(moderateReview(admin, { reviewId, action: "REMOVE", reason: "Again" }))).toBeInstanceOf(ConflictError);

    await moderateReview(admin, { reviewId, action: "RESTORE", reason: "Reviewer edited it with support" });
    expect((await listFreelancerReviews(review.reviewee, page)).items.map((item) => item.id)).toContain(reviewId);
    expect(await FreelancerProfileModel.findOne({ user: review.reviewee }).lean()).toMatchObject({ ratingAvg: 1, ratingCount: 1 });
    const actions = (await AuditLogModel.find({ targetType: "review", targetId: reviewId }).sort({ createdAt: 1, _id: 1 }).lean()).map(
      (entry) => entry.action,
    );
    expect(actions).toEqual(["review.removed", "review.restored"]);
  });

  it("lets staff remove a sample review in place, recomputing the rating without telling the sample reviewer", async () => {
    const admin = actorFromUser(await createAdminUser());
    const sample = await createReview({ isDemo: true, rating: 2 });
    await createFreelancerProfile({ user: sample.reviewee, isDemo: true, ratingAvg: 2, ratingCount: 1 });
    const reviewId = sample._id.toHexString();

    const removed = await moderateReview(admin, { reviewId, action: "REMOVE", reason: "Sample text reads as a real complaint" });
    expect(removed).toMatchObject({ reviewId, removed: true, reviewerId: sample.reviewer.toHexString() });
    // The seeded document is changed, never deleted, so a later seed run cannot bring it back.
    const stored = await ReviewModel.findById(reviewId).lean();
    expect(stored).toMatchObject({ isDemo: true, moderation: { reason: "Sample text reads as a real complaint" } });
    expect(stored?.deletedAt).toBeInstanceOf(Date);
    expect(await FreelancerProfileModel.findOne({ user: sample.reviewee }).lean()).toMatchObject({ ratingAvg: 0, ratingCount: 0 });
    expect(await NotificationModel.countDocuments({ user: sample.reviewer })).toBe(0);
    const audit = await AuditLogModel.findOne({ action: "review.removed", targetId: reviewId }).lean();
    expect(audit?.metadata).toMatchObject({ targetIsDemo: true });
  });

  it("revalidates the profile, contract and admin user pages through the action", async () => {
    const moderator = await createPasswordUser({ role: "ADMIN" });
    await signIn(moderator.email);
    const review = await createReview();
    const result = await moderateReviewAction({ reviewId: review._id.toHexString(), action: "REMOVE", reason: "Spam link" });
    expect(result.ok).toBe(true);
    const contractId = review.contract.toHexString();
    // Every public profile page (the /freelancers layout), both parties' contract pages and their admin pages.
    expect(getRevalidatePathCalls()).toEqual(
      expect.arrayContaining([
        { path: "/admin/reports" },
        { path: "/freelancers", type: "layout" },
        { path: `/client/contracts/${contractId}` },
        { path: `/dashboard/projects/${contractId}` },
        { path: `/admin/users/${review.reviewer.toHexString()}` },
        { path: `/admin/users/${review.reviewee.toHexString()}` },
      ]),
    );
  });

  it("recomputes the client's rating when a freelancer's review of the client is removed and restored", async () => {
    const admin = actorFromUser(await createAdminUser());
    const contract = await createContract({ status: "COMPLETED", completedAt: new Date() });
    const client = contract.client;
    await createClientProfile({ user: client, ratingAvg: 2.5, ratingCount: 2 });
    const reviewerProfile = await createFreelancerProfile({ user: contract.freelancer, ratingAvg: 5, ratingCount: 3 });
    const review = await createReview({ contract: contract._id, reviewer: contract.freelancer, rating: 1, comment: "Abusive text about the client." });
    expect(review.direction).toBe("FREELANCER_TO_CLIENT");
    expect(review.reviewee.toHexString()).toBe(client.toHexString());
    // A second review of the same client, from another contract, stays shown.
    const other = await createContract({ client, status: "COMPLETED", completedAt: new Date() });
    await createReview({ contract: other._id, reviewer: other.freelancer, rating: 4 });
    const reviewId = review._id.toHexString();

    await moderateReview(admin, { reviewId, action: "REMOVE", reason: "Abusive language" });
    expect(await ClientProfileModel.findOne({ user: client }).lean()).toMatchObject({ ratingAvg: 4, ratingCount: 1 });
    const notice = await NotificationModel.findOne({ user: contract.freelancer, title: "Your review was removed" }).lean();
    expect(notice?.link).toBe(`/dashboard/projects/${contract._id.toHexString()}`);

    await moderateReview(admin, { reviewId, action: "RESTORE", reason: "Reviewer edited it with support" });
    expect(await ClientProfileModel.findOne({ user: client }).lean()).toMatchObject({ ratingAvg: 2.5, ratingCount: 2 });
    // The freelancer who wrote the review keeps their own rating.
    expect(await FreelancerProfileModel.findById(reviewerProfile._id).lean()).toMatchObject({ ratingAvg: 5, ratingCount: 3 });
  });
});

describe("reports", () => {
  it("marks a report actioned with a note, audits it and tells the reporter", async () => {
    const admin = actorFromUser(await createAdminUser());
    const report = await createReport();
    const reportId = report._id.toHexString();

    const result = await handleReport(admin, { reportId, outcome: "ACTIONED", note: "  Removed the job  " });

    expect(result.status).toBe("ACTIONED");
    const stored = await ReportModel.findById(reportId).lean();
    expect(stored).toMatchObject({ status: "ACTIONED", resolutionNote: "Removed the job" });
    expect(stored?.handledBy?.toHexString()).toBe(admin.id);
    const audit = await AuditLogModel.findOne({ action: "report.actioned" }).lean();
    expect(audit?.metadata).toMatchObject({ note: "Removed the job", targetType: "JOB" });
    const notice = await NotificationModel.findOne({ user: report.reporter }).lean();
    expect(notice?.title).toBe("We reviewed your report");

    expect(await catchError(handleReport(admin, { reportId, outcome: "DISMISSED", note: "Second look" }))).toBeInstanceOf(ConflictError);
  });

  it("dismisses through the action and refuses demo reports", async () => {
    const adminUser = await createPasswordUser({ role: "ADMIN" });
    const report = await createReport();
    const demoReport = await createReport({ isDemo: true });
    await signIn(adminUser.email);

    const result = await handleReportAction({ reportId: report._id.toHexString(), outcome: "DISMISSED", note: "Not a violation" });
    expect(result.ok).toBe(true);
    expect((await ReportModel.findById(report._id).lean())?.status).toBe("DISMISSED");
    expect(await AuditLogModel.countDocuments({ action: "report.dismissed" })).toBe(1);

    const demo = await handleReportAction({ reportId: demoReport._id.toHexString(), outcome: "DISMISSED", note: "Not a violation" });
    expect(demo.ok ? "ok" : demo.error.code).toBe("DEMO_RESTRICTED");
  });

  it("previews reported messages only for super admins", async () => {
    const reporter = await createUser({ role: "CLIENT" });
    const sender = await createUser({ role: "FREELANCER" });
    const conversation = await createConversation({ participants: [reporter._id, sender._id] });
    const message = await createMessage({ conversation: conversation._id, sender: sender._id, body: "Pay me outside FORGE." });
    await createReport({ reporter: reporter._id, targetType: "MESSAGE", targetId: message._id.toHexString(), reason: "SCAM" });

    const admin = actorFromUser(await createAdminUser());
    const superAdmin = actorFromUser(await createUser({ role: "SUPER_ADMIN", username: null }));
    const [asAdmin] = (await listAdminReports(admin, parseAdminReportFilters({}), PAGE)).items;
    const [asSuperAdmin] = (await listAdminReports(superAdmin, parseAdminReportFilters({}), PAGE)).items;

    expect(asAdmin?.target).toMatchObject({ type: "MESSAGE", message: { contentHidden: true, excerpt: null } });
    expect(asSuperAdmin?.target).toMatchObject({ type: "MESSAGE", message: { contentHidden: false, excerpt: "Pay me outside FORGE." } });
  });

  it("filters reports and counts the open queue", async () => {
    const admin = actorFromUser(await createAdminUser());
    await createReport();
    await createReport({ status: "DISMISSED" });
    await createReport({ isDemo: true });
    await createContactMessage();

    expect((await listAdminReports(admin, parseAdminReportFilters({ status: "OPEN" }), PAGE)).total).toBe(1);
    expect((await listAdminReports(admin, parseAdminReportFilters({}), PAGE)).total).toBe(2);
    expect((await listAdminReports(admin, parseAdminReportFilters({ data: "demo" }), PAGE)).total).toBe(1);
    expect(await countOpenReports(admin)).toEqual({ reports: 1, contactMessages: 1 });
  });
});

describe("contact messages", () => {
  it("lists messages and marks them handled once", async () => {
    const admin = actorFromUser(await createAdminUser());
    const message = await createContactMessage({ topic: "BILLING" });
    await createContactMessage({ status: "HANDLED" });

    const fresh = await listContactMessages(admin, "NEW", PAGE);
    expect(fresh.items.map((item) => item.id)).toEqual([message._id.toHexString()]);

    await markContactMessageHandled(admin, message._id.toHexString());
    const stored = await ContactMessageModel.findById(message._id).lean();
    expect(stored?.status).toBe("HANDLED");
    expect(stored?.handledBy?.toHexString()).toBe(admin.id);
    expect(await AuditLogModel.countDocuments({ action: "contact.handled" })).toBe(1);
    expect(await catchError(markContactMessageHandled(admin, message._id.toHexString()))).toBeInstanceOf(ConflictError);
    expect((await listContactMessages(admin, "NEW", PAGE)).total).toBe(0);
  });
});
