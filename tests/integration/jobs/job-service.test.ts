import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import type { JobFormValues } from "@/lib/validation/jobs";
import { withTransaction } from "@/server/db/transaction";
import {
  ConflictError,
  DemoRestrictedError,
  EmailNotVerifiedError,
  ForbiddenError,
  NotFoundError,
  PlanLimitError,
  ValidationError,
} from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { ClientProfileModel } from "@/server/models/client-profile";
import { FileModel } from "@/server/models/file";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { NotificationModel } from "@/server/models/notification";
import { ProposalModel } from "@/server/models/proposal";
import {
  closeJob,
  createJob,
  deleteDraft,
  pauseJob,
  publishJob,
  recordHire,
  reopenJob,
  retireUserListings,
  updateJob,
} from "@/server/services/jobs/service";
import {
  createCategory,
  createJob as createJobRecord,
  createJobInvitation,
  createPlatformSettings,
  createProposal,
  createSkill,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import {
  clientMember,
  createJobTaxonomy,
  freelancerMember,
  jobValues,
  notificationsOf,
  updateValues,
  uploadedFile,
  type Member,
} from "./helpers";

setupTestDatabase();

async function jobById(id: Types.ObjectId | string) {
  return JobModel.findById(id).orFail().lean();
}

async function jobsPostedBy(member: Member): Promise<number> {
  const profile = await ClientProfileModel.findOne({ user: member.user._id }).orFail().lean();
  return profile.jobsPosted;
}

function fieldErrorsOf(error: unknown): Record<string, string[]> {
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).fieldErrors ?? {};
}

describe("createJob and publishJob", () => {
  it("saves a draft, then publishes it once and counts the first publication", async () => {
    const client = await clientMember();
    const taxonomy = await createJobTaxonomy();

    const draft = await createJob(client.actor, jobValues(taxonomy), { publish: false });
    expect(draft.status).toBe("DRAFT");
    expect(draft.slug).toMatch(/^build-a-booking-dashboard-for-a-yoga-studio-[a-z0-9]+$/);
    const stored = await jobById(draft.jobId);
    expect(stored).toMatchObject({
      status: "DRAFT",
      publishedAt: null,
      budgetType: "FIXED",
      budgetMin: 2_000_000,
      budgetMax: 5_000_000,
      freelancersNeeded: 1,
      visibility: "PUBLIC",
      proposalCount: 0,
      isDemo: false,
    });
    expect(stored.client.toHexString()).toBe(client.id);
    expect(stored.category.toHexString()).toBe(taxonomy.categoryId);
    expect(stored.skills.map(String)).toEqual([taxonomy.skillId]);
    expect(await jobsPostedBy(client)).toBe(0);

    expect((await publishJob(client.actor, draft.jobId)).status).toBe("OPEN");
    expect((await jobById(draft.jobId)).publishedAt).toBeInstanceOf(Date);
    expect(await jobsPostedBy(client)).toBe(1);

    expect(await catchError(publishJob(client.actor, draft.jobId))).toBeInstanceOf(ConflictError);
    expect(await jobsPostedBy(client)).toBe(1);
  });

  it("publishes straight away when asked", async () => {
    const client = await clientMember();
    const taxonomy = await createJobTaxonomy();
    const result = await createJob(client.actor, jobValues(taxonomy), { publish: true });
    expect(result.status).toBe("OPEN");
    expect((await jobById(result.jobId)).publishedAt).toBeInstanceOf(Date);
    expect(await jobsPostedBy(client)).toBe(1);
  });

  it("needs a verified email to publish but not to save a draft", async () => {
    const client = await clientMember({ emailVerified: false });
    const taxonomy = await createJobTaxonomy();

    expect(await catchError(createJob(client.actor, jobValues(taxonomy), { publish: true }))).toBeInstanceOf(EmailNotVerifiedError);
    expect(await JobModel.countDocuments()).toBe(0);

    const draft = await createJob(client.actor, jobValues(taxonomy), { publish: false });
    expect(await catchError(publishJob(client.actor, draft.jobId))).toBeInstanceOf(EmailNotVerifiedError);
    expect((await jobById(draft.jobId)).status).toBe("DRAFT");
  });

  it("checks the category, skills and budget on the server", async () => {
    const client = await clientMember();
    const taxonomy = await createJobTaxonomy();
    const retiredCategory = await createCategory({ isActive: false });
    const retiredSkill = await createSkill({ category: new Types.ObjectId(taxonomy.categoryId), isActive: false });
    const valid = jobValues(taxonomy);
    const manySkills = Array.from({ length: 16 }, () => new Types.ObjectId().toHexString());

    const cases: [JobFormValues, string][] = [
      [{ ...valid, categoryId: retiredCategory._id.toHexString() }, "categoryId"],
      [{ ...valid, categoryId: new Types.ObjectId().toHexString() }, "categoryId"],
      [{ ...valid, skillIds: [retiredSkill._id.toHexString()] }, "skillIds"],
      [{ ...valid, skillIds: [new Types.ObjectId().toHexString()] }, "skillIds"],
      [{ ...valid, skillIds: [] }, "skillIds"],
      [{ ...valid, skillIds: manySkills }, "skillIds"],
      [{ ...valid, budgetMin: 5_000_000, budgetMax: 2_000_000 }, "budgetMax"],
      [{ ...valid, budgetMin: 9_999 }, "budgetMin"],
      [{ ...valid, budgetMax: 1_000_000_001 }, "budgetMax"],
    ];
    for (const [values, field] of cases) {
      const error = await catchError(createJob(client.actor, values, { publish: true }));
      expect(fieldErrorsOf(error), field).toHaveProperty(field);
    }
    expect(await JobModel.countDocuments()).toBe(0);
  });

  it("attaches only the client's own job attachments", async () => {
    const client = await clientMember();
    const taxonomy = await createJobTaxonomy();
    const brief = await uploadedFile(client.user._id, "JOB_ATTACHMENT", "brief.pdf");

    const result = await createJob(client.actor, jobValues(taxonomy, { attachmentIds: [brief._id.toHexString()] }), {
      publish: false,
    });
    const stored = await jobById(result.jobId);
    expect(stored.attachments.map((file) => file.name)).toEqual(["brief.pdf"]);
    expect(stored.attachments[0]?.file.toHexString()).toBe(brief._id.toHexString());
    const file = await FileModel.findById(brief._id).orFail().lean();
    expect(file.contexts.map((context) => [context.type, context.id.toHexString()])).toEqual([["JOB", result.jobId]]);

    const someoneElse = await freelancerMember();
    const theirs = await uploadedFile(someoneElse.user._id, "JOB_ATTACHMENT");
    const wrongPurpose = await uploadedFile(client.user._id, "PROPOSAL_ATTACHMENT");
    for (const id of [theirs._id, wrongPurpose._id]) {
      const error = await catchError(
        createJob(client.actor, jobValues(taxonomy, { attachmentIds: [id.toHexString()] }), { publish: false }),
      );
      expect(fieldErrorsOf(error)).toHaveProperty("attachmentIds");
    }
    expect(await JobModel.countDocuments()).toBe(1);
  });

  it("keeps the client within the open-job limit when publishing and reopening", async () => {
    await createPlatformSettings({ plans: { member: { clientOpenJobs: 1 } } });
    const client = await clientMember();
    const taxonomy = await createJobTaxonomy();

    const first = await createJob(client.actor, jobValues(taxonomy), { publish: true });
    expect(await catchError(createJob(client.actor, jobValues(taxonomy), { publish: true }))).toBeInstanceOf(PlanLimitError);
    const draft = await createJob(client.actor, jobValues(taxonomy), { publish: false });
    expect(await catchError(publishJob(client.actor, draft.jobId))).toBeInstanceOf(PlanLimitError);
    expect((await jobById(draft.jobId)).status).toBe("DRAFT");

    await pauseJob(client.actor, first.jobId);
    expect((await publishJob(client.actor, draft.jobId)).status).toBe("OPEN");
    expect(await catchError(reopenJob(client.actor, first.jobId))).toBeInstanceOf(PlanLimitError);
    expect((await jobById(first.jobId)).status).toBe("PAUSED");
    expect(await JobModel.countDocuments({ client: client.user._id, status: "OPEN" })).toBe(1);
  });

  it("lets sample accounts keep drafts but never publish a job or change a listed one", async () => {
    const demo = await clientMember({ isDemo: true });
    const taxonomy = await createJobTaxonomy();
    expect(await catchError(createJob(demo.actor, jobValues(taxonomy), { publish: true }))).toBeInstanceOf(DemoRestrictedError);
    expect(await JobModel.countDocuments({ client: demo.user._id })).toBe(0);

    const draft = await createJob(demo.actor, jobValues(taxonomy), { publish: false });
    expect(await jobById(draft.jobId)).toMatchObject({ isDemo: true, status: "DRAFT" });
    await updateJob(demo.actor, updateValues(draft.jobId, taxonomy, { title: "A sample draft, edited" }));
    expect(await catchError(updateJob(demo.actor, updateValues(draft.jobId, taxonomy, {}, true)))).toBeInstanceOf(DemoRestrictedError);
    expect(await catchError(publishJob(demo.actor, draft.jobId))).toBeInstanceOf(DemoRestrictedError);
    expect(await jobById(draft.jobId)).toMatchObject({ status: "DRAFT", title: "A sample draft, edited" });

    // A seeded listed job keeps its text: pausing and reopening still work.
    const listed = await createJobRecord({ client: demo.user._id, isDemo: true });
    expect(await catchError(updateJob(demo.actor, updateValues(listed._id, taxonomy)))).toBeInstanceOf(DemoRestrictedError);
    await pauseJob(demo.actor, listed._id.toHexString());
    await reopenJob(demo.actor, listed._id.toHexString());
    expect(await jobById(listed._id)).toMatchObject({ status: "OPEN", title: listed.title });
  });

  it("treats other people's jobs as missing and other roles as forbidden", async () => {
    const owner = await clientMember();
    const taxonomy = await createJobTaxonomy();
    const open = await createJobRecord({ client: owner.user._id });
    const draft = await createJobRecord({ client: owner.user._id, status: "DRAFT", publishedAt: null });
    const stranger = await clientMember();

    const attempts = [
      () => updateJob(stranger.actor, updateValues(open._id, taxonomy)),
      () => publishJob(stranger.actor, draft._id.toHexString()),
      () => pauseJob(stranger.actor, open._id.toHexString()),
      () => closeJob(stranger.actor, open._id.toHexString()),
      () => reopenJob(stranger.actor, open._id.toHexString()),
      () => deleteDraft(stranger.actor, draft._id.toHexString()),
      () => pauseJob(owner.actor, "not-a-job-id"),
    ];
    for (const attempt of attempts) expect(await catchError(attempt)).toBeInstanceOf(NotFoundError);

    const freelancer = await freelancerMember();
    expect(await catchError(createJob(freelancer.actor, jobValues(taxonomy), { publish: false }))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(pauseJob(freelancer.actor, open._id.toHexString()))).toBeInstanceOf(ForbiddenError);

    expect((await jobById(open._id)).status).toBe("OPEN");
    expect((await jobById(draft._id)).status).toBe("DRAFT");
  });
});

describe("updateJob", () => {
  it("edits an open job and tells the applicants still in play what changed", async () => {
    const client = await clientMember();
    const taxonomy = await createJobTaxonomy();
    const created = await createJob(client.actor, jobValues(taxonomy), { publish: true });
    const jobId = new Types.ObjectId(created.jobId);
    const submitted = await createProposal({ job: jobId });
    const shortlisted = await createProposal({ job: jobId, status: "SHORTLISTED" });
    const rejected = await createProposal({ job: jobId, status: "REJECTED" });
    const withdrawn = await createProposal({ job: jobId, status: "WITHDRAWN" });

    const result = await updateJob(
      client.actor,
      updateValues(jobId, taxonomy, { title: "Build a booking dashboard for three yoga studios", budgetMax: "60000" }),
    );
    expect(result).toEqual({ jobId: created.jobId, slug: created.slug, status: "OPEN" });
    expect(await jobById(jobId)).toMatchObject({
      title: "Build a booking dashboard for three yoga studios",
      budgetMin: 2_000_000,
      budgetMax: 6_000_000,
      slug: created.slug,
    });

    const notices = await NotificationModel.find({ type: "SYSTEM" }).lean();
    expect(notices.map((notice) => notice.user.toHexString()).sort()).toEqual(
      [submitted.freelancer.toHexString(), shortlisted.freelancer.toHexString()].sort(),
    );
    const notice = notices.find((item) => item.user.equals(submitted.freelancer));
    expect(notice).toMatchObject({
      title: "A job you applied to was updated",
      link: `/dashboard/applications/${submitted._id.toHexString()}`,
    });
    expect(notice?.body).toContain("title and budget");
    expect(await notificationsOf(rejected.freelancer)).toHaveLength(0);
    expect(await notificationsOf(withdrawn.freelancer)).toHaveLength(0);

    // Saving without a material change tells nobody.
    await updateJob(
      client.actor,
      updateValues(jobId, taxonomy, { title: "Build a booking dashboard for three yoga studios", budgetMax: "60000" }),
    );
    expect(await NotificationModel.countDocuments({ type: "SYSTEM" })).toBe(2);
  });

  it("keeps the budget type once anyone has applied", async () => {
    const client = await clientMember();
    const taxonomy = await createJobTaxonomy();
    const hourly = { budgetType: "HOURLY", budgetMin: "500", budgetMax: "1500" } as const;

    const applied = await createJob(client.actor, jobValues(taxonomy), { publish: true });
    await createProposal({ job: new Types.ObjectId(applied.jobId), status: "WITHDRAWN" });
    const error = await catchError(updateJob(client.actor, updateValues(applied.jobId, taxonomy, hourly)));
    expect(fieldErrorsOf(error)).toHaveProperty("budgetType");
    expect((await jobById(applied.jobId)).budgetType).toBe("FIXED");

    const fresh = await createJob(client.actor, jobValues(taxonomy), { publish: false });
    await updateJob(client.actor, updateValues(fresh.jobId, taxonomy, hourly));
    expect(await jobById(fresh.jobId)).toMatchObject({ budgetType: "HOURLY", budgetMin: 50_000, budgetMax: 150_000 });
  });

  it("edits only draft, open and paused jobs, and never removed ones", async () => {
    const client = await clientMember();
    const taxonomy = await createJobTaxonomy();
    const closed = await createJobRecord({ client: client.user._id, status: "CLOSED" });
    const filled = await createJobRecord({ client: client.user._id, status: "FILLED", hiredCount: 1 });
    const removed = await createJobRecord({
      client: client.user._id,
      status: "PAUSED",
      moderation: { status: "REMOVED", reason: "Asked freelancers to pay a deposit." },
    });

    expect(await catchError(updateJob(client.actor, updateValues(closed._id, taxonomy)))).toBeInstanceOf(ConflictError);
    expect(await catchError(updateJob(client.actor, updateValues(filled._id, taxonomy)))).toBeInstanceOf(ConflictError);
    expect(await catchError(updateJob(client.actor, updateValues(removed._id, taxonomy)))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(reopenJob(client.actor, removed._id.toHexString()))).toBeInstanceOf(ForbiddenError);
    expect((await jobById(closed._id)).title).toBe(closed.title);
    expect((await jobById(removed._id)).status).toBe("PAUSED");
  });

  it("publishes a draft from the edit form", async () => {
    const client = await clientMember();
    const taxonomy = await createJobTaxonomy();
    const draft = await createJob(client.actor, jobValues(taxonomy), { publish: false });
    const result = await updateJob(client.actor, updateValues(draft.jobId, taxonomy, { freelancersNeeded: "2" }, true));
    expect(result.status).toBe("OPEN");
    expect(await jobById(draft.jobId)).toMatchObject({ status: "OPEN", freelancersNeeded: 2 });
    expect(await jobsPostedBy(client)).toBe(1);
  });
});

describe("pauseJob, reopenJob, closeJob and deleteDraft", () => {
  it("pauses, reopens and closes, telling live applicants when the job closes", async () => {
    const client = await clientMember();
    const taxonomy = await createJobTaxonomy();
    const { jobId } = await createJob(client.actor, jobValues(taxonomy), { publish: true });
    const submitted = await createProposal({ job: new Types.ObjectId(jobId) });
    const rejected = await createProposal({ job: new Types.ObjectId(jobId), status: "REJECTED" });

    expect((await pauseJob(client.actor, jobId)).status).toBe("PAUSED");
    expect(await catchError(pauseJob(client.actor, jobId))).toBeInstanceOf(ConflictError);
    expect((await reopenJob(client.actor, jobId)).status).toBe("OPEN");

    expect((await closeJob(client.actor, jobId)).status).toBe("CLOSED");
    expect((await jobById(jobId)).closedAt).toBeInstanceOf(Date);
    expect(await catchError(closeJob(client.actor, jobId))).toBeInstanceOf(ConflictError);
    const notices = await notificationsOf(submitted.freelancer, "SYSTEM");
    expect(notices.map((notice) => notice.title)).toEqual(["A job you applied to was closed"]);
    expect(await notificationsOf(rejected.freelancer)).toHaveLength(0);

    expect((await reopenJob(client.actor, jobId)).status).toBe("OPEN");
    expect((await jobById(jobId)).closedAt).toBeNull();
  });

  it("does not reopen filled jobs or jobs whose positions are all taken", async () => {
    const client = await clientMember();
    const filled = await createJobRecord({ client: client.user._id, status: "FILLED", hiredCount: 1 });
    const full = await createJobRecord({ client: client.user._id, status: "CLOSED", hiredCount: 1, freelancersNeeded: 1 });
    expect(await catchError(reopenJob(client.actor, filled._id.toHexString()))).toBeInstanceOf(ConflictError);
    expect(await catchError(reopenJob(client.actor, full._id.toHexString()))).toBeInstanceOf(ConflictError);
    expect((await jobById(full._id)).status).toBe("CLOSED");
  });

  it("deletes drafts nobody applied to and records the deletion", async () => {
    const client = await clientMember();
    const taxonomy = await createJobTaxonomy();
    const draft = await createJob(client.actor, jobValues(taxonomy), { publish: false });
    await deleteDraft(client.actor, draft.jobId);
    expect(await JobModel.exists({ _id: draft.jobId })).toBeNull();
    const audit = await AuditLogModel.findOne({ action: "job.draft_deleted" }).orFail().lean();
    expect(audit).toMatchObject({ targetType: "Job", targetId: draft.jobId });
    expect(audit.actor?.toHexString()).toBe(client.id);

    const open = await createJob(client.actor, jobValues(taxonomy), { publish: true });
    expect(await catchError(deleteDraft(client.actor, open.jobId))).toBeInstanceOf(ConflictError);
    const applied = await createJobRecord({ client: client.user._id, status: "DRAFT", publishedAt: null });
    await createProposal({ job: applied._id, status: "WITHDRAWN" });
    expect(await catchError(deleteDraft(client.actor, applied._id.toHexString()))).toBeInstanceOf(ConflictError);
    expect(await JobModel.countDocuments()).toBe(2);
  });
});

describe("recordHire (§22)", () => {
  it("counts hires and fills the job when every position is taken", async () => {
    const job = await createJobRecord({ freelancersNeeded: 2 });
    await recordHire(job._id.toHexString(), null);
    expect(await jobById(job._id)).toMatchObject({ hiredCount: 1, status: "OPEN" });

    await withTransaction((session) => recordHire(job._id.toHexString(), session));
    const filled = await jobById(job._id);
    expect(filled).toMatchObject({ hiredCount: 2, status: "FILLED" });
    expect(filled.closedAt).toBeInstanceOf(Date);
  });

  it("fills a closed job without changing when it closed, and joins the caller's transaction", async () => {
    const closedAt = new Date(Date.now() - 60 * 60 * 1000);
    const job = await createJobRecord({ status: "CLOSED", closedAt });

    const rolledBack = await catchError(
      withTransaction(async (session) => {
        await recordHire(job._id.toHexString(), session);
        throw new Error("The contract could not be created.");
      }),
    );
    expect(rolledBack).toBeInstanceOf(Error);
    expect(await jobById(job._id)).toMatchObject({ hiredCount: 0, status: "CLOSED" });

    await recordHire(job._id.toHexString(), null);
    expect(await jobById(job._id)).toMatchObject({ hiredCount: 1, status: "FILLED", closedAt });
  });

  it("raises NotFoundError for unknown jobs", async () => {
    expect(await catchError(recordHire(new Types.ObjectId().toHexString(), null))).toBeInstanceOf(NotFoundError);
    expect(await catchError(recordHire("not-a-job-id", null))).toBeInstanceOf(NotFoundError);
  });
});

describe("retireUserListings (§22)", () => {
  const none = { jobsPaused: 0, jobsClosed: 0, proposalsWithdrawn: 0, invitationsDeclined: 0, invitationsExpired: 0 };

  it("PAUSE takes a client's open jobs off the market and leaves everything else", async () => {
    const client = await clientMember();
    const open = await createJobRecord({ client: client.user._id });
    const alsoOpen = await createJobRecord({ client: client.user._id });
    const draft = await createJobRecord({ client: client.user._id, status: "DRAFT", publishedAt: null });
    const closed = await createJobRecord({ client: client.user._id, status: "CLOSED" });
    const proposal = await createProposal({ job: open._id });
    const invitation = await createJobInvitation({ job: alsoOpen._id });

    expect(await retireUserListings(client.id, "PAUSE")).toEqual({ ...none, jobsPaused: 2 });
    expect((await jobById(open._id)).status).toBe("PAUSED");
    expect((await jobById(alsoOpen._id)).status).toBe("PAUSED");
    expect((await jobById(draft._id)).status).toBe("DRAFT");
    expect((await jobById(closed._id)).status).toBe("CLOSED");
    expect((await ProposalModel.findById(proposal._id).orFail().lean()).status).toBe("SUBMITTED");
    expect((await JobInvitationModel.findById(invitation._id).orFail().lean()).status).toBe("PENDING");
    expect(await NotificationModel.countDocuments()).toBe(0);
  });

  it("CLOSE closes a client's listings and expires the invitations they sent", async () => {
    const client = await clientMember();
    const open = await createJobRecord({ client: client.user._id });
    const paused = await createJobRecord({ client: client.user._id, status: "PAUSED" });
    const draft = await createJobRecord({ client: client.user._id, status: "DRAFT", publishedAt: null });
    const filled = await createJobRecord({ client: client.user._id, status: "FILLED", hiredCount: 1 });
    const pending = await createJobInvitation({ job: open._id });
    const accepted = await createJobInvitation({ job: paused._id, status: "ACCEPTED", respondedAt: new Date() });

    const result = await withTransaction((session) => retireUserListings(client.id, "CLOSE", session));
    expect(result).toEqual({ ...none, jobsClosed: 3, invitationsExpired: 1 });
    for (const job of [open, paused, draft]) {
      const stored = await jobById(job._id);
      expect(stored.status).toBe("CLOSED");
      expect(stored.closedAt).toBeInstanceOf(Date);
    }
    expect((await jobById(filled._id)).status).toBe("FILLED");
    expect((await JobInvitationModel.findById(pending._id).orFail().lean()).status).toBe("EXPIRED");
    expect((await JobInvitationModel.findById(accepted._id).orFail().lean()).status).toBe("ACCEPTED");
    expect(await NotificationModel.countDocuments()).toBe(0);
  });

  it("CLOSE withdraws a freelancer's live proposals and declines their invitations", async () => {
    const freelancer = await freelancerMember();
    const first = await createJobRecord({ proposalCount: 1 });
    const second = await createJobRecord({ proposalCount: 1 });
    const third = await createJobRecord({ proposalCount: 1 });
    const submitted = await createProposal({ job: first._id, freelancer: freelancer.user._id });
    const shortlisted = await createProposal({ job: second._id, freelancer: freelancer.user._id, status: "SHORTLISTED" });
    const rejected = await createProposal({ job: third._id, freelancer: freelancer.user._id, status: "REJECTED" });
    const invitation = await createJobInvitation({ freelancer: freelancer.user._id });

    expect(await retireUserListings(freelancer.id, "CLOSE")).toEqual({ ...none, proposalsWithdrawn: 2, invitationsDeclined: 1 });
    for (const proposal of [submitted, shortlisted]) {
      const stored = await ProposalModel.findById(proposal._id).orFail().lean();
      expect(stored.status).toBe("WITHDRAWN");
      const last = stored.statusHistory.at(-1);
      expect(last?.status).toBe("WITHDRAWN");
      expect(last?.by.toHexString()).toBe(freelancer.id);
    }
    expect((await ProposalModel.findById(rejected._id).orFail().lean()).status).toBe("REJECTED");
    expect((await jobById(first._id)).proposalCount).toBe(0);
    expect((await jobById(second._id)).proposalCount).toBe(0);
    expect((await jobById(third._id)).proposalCount).toBe(1);
    const declined = await JobInvitationModel.findById(invitation._id).orFail().lean();
    expect(declined.status).toBe("DECLINED");
    expect(declined.respondedAt).toBeInstanceOf(Date);
    expect(await NotificationModel.countDocuments()).toBe(0);
  });

  it("commits or rolls back with the caller's transaction", async () => {
    const freelancer = await freelancerMember();
    const job = await createJobRecord({ proposalCount: 1 });
    const proposal = await createProposal({ job: job._id, freelancer: freelancer.user._id });

    const rolledBack = await catchError(
      withTransaction(async (session) => {
        await retireUserListings(freelancer.id, "CLOSE", session);
        throw new Error("The account change failed.");
      }),
    );
    expect(rolledBack).toBeInstanceOf(Error);
    expect((await ProposalModel.findById(proposal._id).orFail().lean()).status).toBe("SUBMITTED");
    expect((await jobById(job._id)).proposalCount).toBe(1);
  });

  it("does nothing for ids that are not ObjectIds", async () => {
    expect(await retireUserListings("not-a-user-id", "CLOSE")).toEqual(none);
  });
});
