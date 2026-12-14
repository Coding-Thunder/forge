import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import {
  countClientJobsByTab,
  getClientJobDetail,
  getClientJobsPage,
  getJobForEdit,
  getJobFormOptions,
  getOpenJobAllowance,
  searchInviteCandidates,
} from "@/server/services/jobs/read";
import {
  createCategory,
  createJob,
  createJobInvitation,
  createPlatformSettings,
  createProposal,
  createSkill,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { clientMember, freelancerMember } from "./helpers";

setupTestDatabase();

const PAGE = { page: 1, pageSize: 20 };

describe("client job lists", () => {
  it("splits the client's own jobs into tabs, with filled jobs under closed", async () => {
    const client = await clientMember();
    const open = await createJob({ client: client.user._id });
    await createJob({ client: client.user._id, status: "DRAFT", publishedAt: null });
    await createJob({ client: client.user._id, status: "PAUSED" });
    const closed = await createJob({ client: client.user._id, status: "CLOSED", closedAt: new Date() });
    const filled = await createJob({ client: client.user._id, status: "FILLED", hiredCount: 1 });
    await createJob({ client: client.user._id, deletedAt: new Date() });
    await createJob();

    expect(await countClientJobsByTab(client.actor)).toEqual({ open: 1, drafts: 1, paused: 1, closed: 2 });
    const openTab = await getClientJobsPage(client.actor, "open", PAGE);
    expect(openTab.page.items.map((job) => job.id)).toEqual([open._id.toHexString()]);
    const closedTab = await getClientJobsPage(client.actor, "closed", PAGE);
    expect(closedTab.page.items.map((job) => job.id).sort()).toEqual(
      [closed._id.toHexString(), filled._id.toHexString()].sort(),
    );
    expect(closedTab.page.total).toBe(2);
  });

  it("summarises one job for its client and nobody else", async () => {
    const client = await clientMember();
    const job = await createJob({ client: client.user._id, proposalCount: 2 });
    await createProposal({ job: job._id });
    await createProposal({ job: job._id, status: "SHORTLISTED" });
    await createProposal({ job: job._id, status: "WITHDRAWN" });
    await createJobInvitation({ job: job._id });

    const detail = await getClientJobDetail(client.actor, job._id.toHexString());
    expect(detail).toMatchObject({
      id: job._id.toHexString(),
      status: "OPEN",
      invitationsSent: 1,
      canEdit: true,
      canDelete: false,
    });
    expect(detail?.proposalsByStatus).toEqual({ SUBMITTED: 1, SHORTLISTED: 1, ACCEPTED: 0, REJECTED: 0, WITHDRAWN: 1 });

    const stranger = await clientMember();
    expect(await getClientJobDetail(stranger.actor, job._id.toHexString())).toBeNull();
    expect(await getClientJobDetail(client.actor, "not-a-job-id")).toBeNull();
  });

  it("gives the edit form rupee values and says whether anyone has applied", async () => {
    const client = await clientMember();
    const job = await createJob({ client: client.user._id, budgetMin: 2_000_050, budgetMax: 5_000_000, freelancersNeeded: 3 });

    const edit = await getJobForEdit(client.actor, job._id.toHexString());
    expect(edit).toMatchObject({ canEdit: true, hasProposals: false });
    expect(edit?.values).toMatchObject({
      budgetMin: "20000.50",
      budgetMax: "50000",
      freelancersNeeded: "3",
      categoryId: job.category.toHexString(),
      skillIds: job.skills.map((id) => id.toHexString()),
    });

    await createProposal({ job: job._id, status: "WITHDRAWN" });
    expect((await getJobForEdit(client.actor, job._id.toHexString()))?.hasProposals).toBe(true);
    const removed = await createJob({ client: client.user._id, moderation: { status: "REMOVED", reason: "Spam." } });
    expect((await getJobForEdit(client.actor, removed._id.toHexString()))?.canEdit).toBe(false);
    expect(await getJobForEdit((await clientMember()).actor, job._id.toHexString())).toBeNull();
  });
});

describe("job form options and allowance", () => {
  it("offers active categories and skills, plus the retired ones a job already uses", async () => {
    const active = await createCategory({ name: "Web development" });
    const retired = await createCategory({ name: "Legacy systems", isActive: false });
    const react = await createSkill({ name: "React", category: active._id });
    const cobol = await createSkill({ name: "COBOL", category: retired._id, isActive: false });

    const fresh = await getJobFormOptions();
    expect(fresh.categories.map((category) => category.name)).toEqual(["Web development"]);
    expect(fresh.skills.map((skill) => skill.id)).toEqual([react._id.toHexString()]);

    const editing = await getJobFormOptions({ categoryId: retired._id.toHexString(), skillIds: [cobol._id.toHexString()] });
    expect(editing.categories.map((category) => category.name).sort()).toEqual(["Legacy systems", "Web development"]);
    expect(editing.skills.map((skill) => [skill.name, skill.categoryName])).toEqual([
      ["COBOL", "Legacy systems"],
      ["React", "Web development"],
    ]);
  });

  it("reports whether the client can open another job", async () => {
    await createPlatformSettings({ plans: { member: { clientOpenJobs: 1 } } });
    const client = await clientMember();
    expect(await getOpenJobAllowance(client.actor)).toEqual({ hasAccess: true, openJobsCount: 0, openJobsLimit: 1, canOpen: true });
    await createJob({ client: client.user._id });
    expect(await getOpenJobAllowance(client.actor)).toEqual({ hasAccess: true, openJobsCount: 1, openJobsLimit: 1, canOpen: false });

    const lapsed = await clientMember({ membership: "expired" });
    expect(await getOpenJobAllowance(lapsed.actor)).toMatchObject({ hasAccess: false, canOpen: false });
  });
});

describe("searchInviteCandidates", () => {
  it("suggests public freelancers who share the job's skills, best match first, with their status on the job", async () => {
    const client = await clientMember();
    const category = await createCategory();
    const react = await createSkill({ name: "React", category: category._id });
    const node = await createSkill({ name: "Node.js", category: category._id });
    const job = await createJob({ client: client.user._id, category: category._id, skills: [react._id, node._id] });

    const both = await freelancerMember({}, { skills: [react._id, node._id], headline: "React and Node.js developer" });
    const one = await freelancerMember({}, { skills: [react._id], ratingAvg: 4.9 });
    await freelancerMember({}, { skills: [react._id], visibility: "PRIVATE" });
    await freelancerMember({ status: "SUSPENDED" }, { skills: [react._id] });
    await freelancerMember({ isDemo: true }, { skills: [react._id] });
    await freelancerMember({}, { skills: [new Types.ObjectId()] });
    await createJobInvitation({ job: job._id, freelancer: both.user._id });
    await createProposal({ job: job._id, freelancer: one.user._id });

    const result = await searchInviteCandidates(client.actor, job._id.toHexString(), { params: PAGE });
    expect(result?.job).toMatchObject({ id: job._id.toHexString(), acceptingInvites: true });
    expect(result?.candidates.total).toBe(2);
    expect(result?.candidates.items.map((item) => [item.id, item.matchedSkills, item.invitationStatus, item.proposalStatus])).toEqual([
      [both.id, 2, "PENDING", null],
      [one.id, 1, null, "SUBMITTED"],
    ]);
    expect(result?.candidates.items[0]?.skills).toEqual(["React", "Node.js"]);

    const byName = await searchInviteCandidates(client.actor, job._id.toHexString(), { q: "node.js developer", params: PAGE });
    expect(byName?.candidates.items.map((item) => item.id)).toEqual([both.id]);
    expect(await searchInviteCandidates((await clientMember()).actor, job._id.toHexString(), { params: PAGE })).toBeNull();
  });
});
