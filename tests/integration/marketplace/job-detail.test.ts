import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { JobModel } from "@/server/models/job";
import { getJobBySlug, getJobMetadata } from "@/server/services/marketplace/jobs";
import {
  createAdminUser,
  createClientUser,
  createContract,
  createFreelancerUser,
  createJob,
  createJobInvitation,
  createProposal,
  createSavedJob,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { clientWithProfile, createTaxonomy, setDemoMode, supportViewerOf, viewerOf, webJob } from "./helpers";

setupTestDatabase();

async function viewCountOf(jobId: Types.ObjectId): Promise<number> {
  return (await JobModel.findById(jobId).select({ viewCount: 1 }).lean())?.viewCount ?? 0;
}

describe("getJobBySlug", () => {
  it("returns an open job with its client, skills, attachments and the viewer's relation", async () => {
    const taxonomy = await createTaxonomy();
    const client = await clientWithProfile({ companyName: "Kite Logistics", country: "India", ratingAvg: 4.2, ratingCount: 5 });
    const job = await webJob(taxonomy, {
      title: "Detail page job",
      client,
      skills: [taxonomy.react, taxonomy.node],
      freelancersNeeded: 2,
      attachments: [
        { file: new Types.ObjectId(), url: "/api/files/private/jobs/brief.pdf", name: "brief.pdf", size: 2048, mimeType: "application/pdf" },
        { file: new Types.ObjectId(), url: "javascript:alert(1)", name: "bad.pdf", size: 10, mimeType: "application/pdf" },
      ],
    });
    // Client history: one more published job, one draft, one hire.
    await webJob(taxonomy, { title: "Another job of the client", client, status: "CLOSED" });
    await webJob(taxonomy, { title: "Unpublished job of client", client, status: "DRAFT", publishedAt: null });
    const hiredProposal = await createProposal({ job: job._id, status: "ACCEPTED" });
    await createContract({ proposal: hiredProposal._id, status: "ACTIVE" });

    const freelancer = await createFreelancerUser();
    await createSavedJob({ user: freelancer._id, job: job._id });
    const proposal = await createProposal({ job: job._id, freelancer: freelancer._id });

    const page = await getJobBySlug(viewerOf(freelancer), job.slug.toUpperCase());
    expect(page).not.toBeNull();
    expect(page?.job).toMatchObject({
      id: job._id.toHexString(),
      title: "Detail page job",
      status: "OPEN",
      visibility: "PUBLIC",
      freelancersNeeded: 2,
      currency: "INR",
      deleted: false,
      moderation: { status: "OK", reason: null },
      category: { slug: "web-development" },
      client: {
        id: client.toHexString(),
        displayName: "Kite Logistics",
        companyName: "Kite Logistics",
        country: "India",
        ratingAvg: 4.2,
        ratingCount: 5,
        jobsPosted: 2,
        hires: 1,
      },
    });
    expect(page?.job.skills.map((skill) => skill.slug).sort()).toEqual(["node-js", "react"]);
    expect(page?.job.attachments).toEqual([
      expect.objectContaining({ name: "brief.pdf", url: "/api/files/private/jobs/brief.pdf", size: 2048 }),
    ]);
    expect(page?.job.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(page?.viewerState).toEqual({
      isOwner: false,
      isAdmin: false,
      proposal: { id: proposal._id.toHexString(), status: "SUBMITTED" },
      invited: false,
      saved: true,
    });
  });

  it("returns null for unknown or malformed slugs", async () => {
    const viewer = viewerOf(await createFreelancerUser());
    expect(await getJobBySlug(viewer, "no-such-job-anywhere")).toBeNull();
    expect(await getJobBySlug(viewer, "../../etc")).toBeNull();
  });

  it("shows closed and filled jobs, and hides drafts, paused, removed and deleted jobs from other members", async () => {
    const taxonomy = await createTaxonomy();
    const owner = await createClientUser();
    const member = viewerOf(await createFreelancerUser());
    const otherClient = viewerOf(await createClientUser());
    const admin = viewerOf(await createAdminUser());

    for (const status of ["CLOSED", "FILLED"] as const) {
      const job = await webJob(taxonomy, { title: `Job that is ${status.toLowerCase()}`, client: owner._id, status });
      expect((await getJobBySlug(member, job.slug))?.job.status).toBe(status);
    }

    const hidden = [
      await webJob(taxonomy, { title: "Hidden draft job", client: owner._id, status: "DRAFT", publishedAt: null }),
      await webJob(taxonomy, { title: "Hidden paused job", client: owner._id, status: "PAUSED" }),
      await webJob(taxonomy, { title: "Hidden removed job", client: owner._id, moderation: { status: "REMOVED", reason: "Spam" } }),
      await webJob(taxonomy, { title: "Hidden deleted job", client: owner._id, deletedAt: new Date() }),
    ];
    for (const job of hidden) {
      expect(await getJobBySlug(member, job.slug), job.title).toBeNull();
      expect(await getJobBySlug(otherClient, job.slug), job.title).toBeNull();
      expect(await getJobBySlug(null, job.slug), job.title).toBeNull();
      expect((await getJobBySlug(viewerOf(owner), job.slug))?.viewerState.isOwner, job.title).toBe(true);
      expect((await getJobBySlug(admin, job.slug))?.viewerState.isAdmin, job.title).toBe(true);
    }
    const removed = await getJobBySlug(admin, hidden[2]?.slug ?? "");
    expect(removed?.job.moderation).toEqual({ status: "REMOVED", reason: "Spam" });
    expect((await getJobBySlug(admin, hidden[3]?.slug ?? ""))?.job.deleted).toBe(true);
  });

  it("shows invite-only jobs only to invited freelancers, applicants, the client and admins", async () => {
    const taxonomy = await createTaxonomy();
    const job = await webJob(taxonomy, { title: "Invite only detail job", visibility: "INVITE_ONLY" });
    const stranger = await createFreelancerUser();
    const invited = await createFreelancerUser();
    const applicant = await createFreelancerUser();
    await createJobInvitation({ job: job._id, freelancer: invited._id });
    await createProposal({ job: job._id, freelancer: applicant._id });

    expect(await getJobBySlug(viewerOf(stranger), job.slug)).toBeNull();
    expect((await getJobBySlug(viewerOf(invited), job.slug))?.viewerState.invited).toBe(true);
    expect((await getJobBySlug(viewerOf(applicant), job.slug))?.viewerState.proposal?.status).toBe("SUBMITTED");
    expect(await getJobBySlug(viewerOf(await createAdminUser()), job.slug)).not.toBeNull();
  });

  it("hides demo jobs from members while demo mode is off", async () => {
    const taxonomy = await createTaxonomy();
    const job = await webJob(taxonomy, { title: "Sample detail job", isDemo: true });
    const member = viewerOf(await createFreelancerUser());

    expect((await getJobBySlug(member, job.slug))?.job.isDemo).toBe(true);
    await setDemoMode(false);
    expect(await getJobBySlug(member, job.slug)).toBeNull();
    expect(await getJobBySlug(viewerOf(await createAdminUser()), job.slug)).not.toBeNull();
  });

  it("lists related open jobs by shared category or skills, best overlap first", async () => {
    const taxonomy = await createTaxonomy();
    const job = await webJob(taxonomy, { title: "Main related job", skills: [taxonomy.react, taxonomy.node] });
    await webJob(taxonomy, { title: "Same category only", skills: [taxonomy.figma] });
    await webJob(taxonomy, { title: "Shares both skills", skills: [taxonomy.react, taxonomy.node] });
    await createJob({ title: "Other category, one skill", category: taxonomy.design, skills: [taxonomy.react] });
    await createJob({ title: "Unrelated design job", category: taxonomy.design, skills: [taxonomy.figma] });
    await webJob(taxonomy, { title: "Closed related job", status: "CLOSED" });

    const page = await getJobBySlug(viewerOf(await createFreelancerUser()), job.slug);
    expect(page?.related.map((item) => item.title)).toEqual(["Shares both skills", "Other category, one skill", "Same category only"]);
  });
});

describe("job views", () => {
  it("count once per viewer per day and never for the client, admins, support view or signed-out requests", async () => {
    const taxonomy = await createTaxonomy();
    const owner = await createClientUser();
    const job = await webJob(taxonomy, { title: "Counted views job", client: owner._id });
    const freelancer = await createFreelancerUser();
    const otherFreelancer = await createFreelancerUser();

    await getJobBySlug(viewerOf(freelancer), job.slug);
    await getJobBySlug(viewerOf(freelancer), job.slug);
    expect(await viewCountOf(job._id)).toBe(1);

    await getJobBySlug(viewerOf(otherFreelancer), job.slug);
    expect(await viewCountOf(job._id)).toBe(2);

    await getJobBySlug(viewerOf(owner), job.slug);
    await getJobBySlug(viewerOf(await createAdminUser()), job.slug);
    await getJobBySlug(supportViewerOf(await createFreelancerUser()), job.slug);
    await getJobBySlug(null, job.slug);
    await getJobMetadata(viewerOf(await createFreelancerUser()), job.slug);
    expect(await viewCountOf(job._id)).toBe(2);
  });

  it("count only within one realm: members never add to a sample job's counter, nor sample accounts to a genuine one", async () => {
    const taxonomy = await createTaxonomy();
    const sampleJob = await webJob(taxonomy, { title: "Sample viewed job", isDemo: true, viewCount: 40 });
    const genuineJob = await webJob(taxonomy, { title: "Genuine viewed job" });
    const member = viewerOf(await createFreelancerUser());
    const sampleAccount = viewerOf(await createFreelancerUser({ isDemo: true }));

    expect((await getJobBySlug(member, sampleJob.slug))?.job.isDemo).toBe(true);
    expect(await getJobBySlug(sampleAccount, genuineJob.slug)).not.toBeNull();
    expect(await viewCountOf(sampleJob._id)).toBe(40);
    expect(await viewCountOf(genuineJob._id)).toBe(0);

    await getJobBySlug(sampleAccount, sampleJob.slug);
    await getJobBySlug(member, genuineJob.slug);
    expect(await viewCountOf(sampleJob._id)).toBe(41);
    expect(await viewCountOf(genuineJob._id)).toBe(1);
  });

  it("do not change the job's updatedAt", async () => {
    const taxonomy = await createTaxonomy();
    const job = await webJob(taxonomy, { title: "Timestamp views job" });
    const before = (await JobModel.findById(job._id).lean())?.updatedAt;
    await getJobBySlug(viewerOf(await createFreelancerUser()), job.slug);
    const after = await JobModel.findById(job._id).lean();
    expect(after?.viewCount).toBe(1);
    expect(after?.updatedAt).toEqual(before);
  });
});

describe("getJobMetadata", () => {
  it("applies the same visibility rules", async () => {
    const taxonomy = await createTaxonomy();
    const job = await webJob(taxonomy, { title: "Metadata job title" });
    const draft = await webJob(taxonomy, { title: "Metadata draft title", status: "DRAFT", publishedAt: null });
    const viewer = viewerOf(await createFreelancerUser());
    expect(await getJobMetadata(viewer, job.slug)).toMatchObject({ title: "Metadata job title" });
    expect(await getJobMetadata(viewer, draft.slug)).toBeNull();
  });
});
