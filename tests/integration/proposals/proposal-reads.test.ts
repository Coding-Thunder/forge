import { describe, expect, it } from "vitest";
import { JobInvitationModel } from "@/server/models/job-invitation";
import {
  getApplyContext,
  getProposalReview,
  listApplicants,
  listClientApplications,
  listFreelancerProposals,
} from "@/server/services/proposals/read";
import { createJob, createJobInvitation, createPlatformSettings, createProposal, daysFromNow } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { clientMember, freelancerMember } from "../jobs/helpers";

setupTestDatabase();

const PAGE = { page: 1, pageSize: 20 };

describe("getApplyContext", () => {
  it("hides jobs the viewer may not see", async () => {
    const freelancer = await freelancerMember();
    const hidden = [
      await createJob({ status: "DRAFT", publishedAt: null }),
      await createJob({ status: "PAUSED" }),
      await createJob({ moderation: { status: "REMOVED", reason: "Asked for payment outside FORGE." } }),
      await createJob({ visibility: "INVITE_ONLY" }),
      await createJob({ deletedAt: new Date() }),
    ];
    for (const job of hidden) expect(await getApplyContext(freelancer.actor, job.slug), job.slug).toBeNull();
    expect(await getApplyContext(freelancer.actor, "no-such-job")).toBeNull();

    const sample = await createJob({ isDemo: true });
    await createPlatformSettings({ features: { demoMode: false } });
    expect(await getApplyContext(freelancer.actor, sample.slug)).toBeNull();
    await createPlatformSettings({ features: { demoMode: true } });
    expect((await getApplyContext(freelancer.actor, sample.slug))?.block).toBe("DEMO_LISTING");
  });

  it("explains why the viewer can't apply", async () => {
    const client = await clientMember();
    const job = await createJob({ client: client.user._id });
    const freelancer = await freelancerMember();

    const ready = await getApplyContext(freelancer.actor, job.slug.toUpperCase());
    expect(ready).toMatchObject({
      block: null,
      existingProposal: null,
      reapplying: false,
      invitation: null,
      previous: null,
      usage: { used: 0, limit: 60, hasAccess: true },
    });
    expect(ready?.job).toMatchObject({ id: job._id.toHexString(), slug: job.slug, status: "OPEN", isDemo: false });

    expect((await getApplyContext(client.actor, job.slug))?.block).toBe("OWN_JOB");
    expect((await getApplyContext((await clientMember()).actor, job.slug))?.block).toBe("NOT_FREELANCER");
    expect((await getApplyContext((await freelancerMember({ emailVerified: false })).actor, job.slug))?.block).toBe(
      "EMAIL_UNVERIFIED",
    );
    expect((await getApplyContext((await freelancerMember({ isDemo: true })).actor, job.slug))?.block).toBe("REAL_LISTING");
    expect((await getApplyContext(freelancer.actor, (await createJob({ status: "CLOSED" })).slug))?.block).toBe("NOT_OPEN");

    const applied = await createProposal({ job: job._id, freelancer: freelancer.user._id });
    expect(await getApplyContext(freelancer.actor, job.slug)).toMatchObject({
      block: "ALREADY_APPLIED",
      existingProposal: { id: applied._id.toHexString(), status: "SUBMITTED" },
    });

    await createPlatformSettings({ plans: { member: { freelancerProposalsPerMonth: 1 } } });
    const another = await createJob();
    expect(await getApplyContext(freelancer.actor, another.slug)).toMatchObject({
      block: "LIMIT_REACHED",
      usage: { used: 1, limit: 1, hasAccess: true },
    });
  });

  it("prefills a withdrawn proposal and honours invitations to invite-only jobs", async () => {
    const freelancer = await freelancerMember();
    const job = await createJob();
    const withdrawn = await createProposal({
      job: job._id,
      freelancer: freelancer.user._id,
      status: "WITHDRAWN",
      bidAmount: 2_800_000,
      deliveryDays: 10,
    });
    expect(await getApplyContext(freelancer.actor, job.slug)).toMatchObject({
      block: null,
      reapplying: true,
      existingProposal: { id: withdrawn._id.toHexString(), status: "WITHDRAWN" },
      previous: { bidAmount: 2_800_000, deliveryDays: 10, portfolioRefs: [], attachments: [] },
    });

    const inviteOnly = await createJob({ visibility: "INVITE_ONLY" });
    const invitation = await createJobInvitation({
      job: inviteOnly._id,
      freelancer: freelancer.user._id,
      message: "We would like your proposal.",
    });
    expect(await getApplyContext(freelancer.actor, inviteOnly.slug)).toMatchObject({
      block: null,
      invitation: { id: invitation._id.toHexString(), status: "PENDING", message: "We would like your proposal." },
    });

    await JobInvitationModel.updateOne({ _id: invitation._id }, { $set: { expiresAt: daysFromNow(-1) } });
    expect(await getApplyContext(freelancer.actor, inviteOnly.slug)).toMatchObject({
      block: "INVITE_ONLY",
      invitation: { status: "EXPIRED" },
    });
    // Reading never writes: the invitation is still PENDING in the database.
    expect((await JobInvitationModel.findById(invitation._id).orFail().lean()).status).toBe("PENDING");
  });
});

describe("applicant lists", () => {
  it("lists a job's applicants for its client, hiding withdrawn ones unless asked", async () => {
    const client = await clientMember();
    const job = await createJob({ client: client.user._id });
    const jobId = job._id.toHexString();
    const low = await createProposal({ job: job._id, bidAmount: 2_500_000 });
    const high = await createProposal({ job: job._id, bidAmount: 4_500_000, status: "SHORTLISTED" });
    const withdrawn = await createProposal({ job: job._id, status: "WITHDRAWN" });

    const cheapest = await listApplicants(client.actor, jobId, { status: "all", sort: "bid_low", params: PAGE });
    expect(cheapest?.items.map((item) => item.id)).toEqual([low._id.toHexString(), high._id.toHexString()]);
    const dearest = await listApplicants(client.actor, jobId, { status: "all", sort: "bid_high", params: PAGE });
    expect(dearest?.items.map((item) => item.id)).toEqual([high._id.toHexString(), low._id.toHexString()]);
    const shortlisted = await listApplicants(client.actor, jobId, { status: "SHORTLISTED", sort: "newest", params: PAGE });
    expect(shortlisted?.items.map((item) => item.id)).toEqual([high._id.toHexString()]);
    const gone = await listApplicants(client.actor, jobId, { status: "WITHDRAWN", sort: "newest", params: PAGE });
    expect(gone?.items.map((item) => item.id)).toEqual([withdrawn._id.toHexString()]);

    const stranger = await clientMember();
    expect(await listApplicants(stranger.actor, jobId, { status: "all", sort: "newest", params: PAGE })).toBeNull();
    const everywhere = await listClientApplications(client.actor, { jobId: null, status: "all", sort: "newest", params: PAGE });
    expect(everywhere.items.map((item) => item.job.id)).toEqual([jobId, jobId]);
    expect((await listClientApplications(stranger.actor, { jobId, status: "all", sort: "newest", params: PAGE })).items).toEqual([]);
  });

  it("shows the client's private note in the review drawer only", async () => {
    const client = await clientMember();
    const job = await createJob({ client: client.user._id });
    const proposal = await createProposal({ job: job._id, clientNote: "Ask about weekend availability." });

    const review = await getProposalReview(client.actor, job._id.toHexString(), proposal._id.toHexString());
    expect(review).toMatchObject({ id: proposal._id.toHexString(), clientNote: "Ask about weekend availability.", hasNote: true });
    expect(review?.history.map((entry) => entry.status)).toEqual(["SUBMITTED"]);
    const otherJob = await createJob({ client: client.user._id });
    expect(await getProposalReview(client.actor, otherJob._id.toHexString(), proposal._id.toHexString())).toBeNull();
  });

  it("lists a freelancer's applications by status with a count per tab", async () => {
    const freelancer = await freelancerMember();
    const submitted = await createProposal({ freelancer: freelancer.user._id });
    await createProposal({ freelancer: freelancer.user._id, status: "REJECTED" });
    await createProposal({ freelancer: freelancer.user._id, status: "WITHDRAWN" });
    await createProposal({ status: "SUBMITTED" });

    const tab = await listFreelancerProposals(freelancer.actor, "SUBMITTED", PAGE);
    expect(tab.page.items.map((item) => item.id)).toEqual([submitted._id.toHexString()]);
    expect(tab.counts).toEqual({ all: 3, SUBMITTED: 1, SHORTLISTED: 0, ACCEPTED: 0, REJECTED: 1, WITHDRAWN: 1 });
    expect(JSON.stringify(tab)).not.toContain("clientNote");
  });
});
