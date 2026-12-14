import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import type { Actor } from "@/server/auth/viewer";
import { ConflictError, DemoRestrictedError, ForbiddenError, NotFoundError } from "@/server/errors";
import { JobModel } from "@/server/models/job";
import { SavedJobModel } from "@/server/models/saved-job";
import { getSavedJobIds, listSavedJobs, saveJob, unsaveJob } from "@/server/services/marketplace/saved-jobs";
import {
  actorFromUser,
  createAdminUser,
  createClientUser,
  createFreelancerUser,
  createJob,
  createJobInvitation,
  createSavedJob,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { daysAgo, setDemoMode } from "./helpers";

setupTestDatabase();

async function freelancerActor(isDemo = false): Promise<Actor> {
  return actorFromUser(await createFreelancerUser({ isDemo }));
}

function savedCount(actor: Actor, jobId?: Types.ObjectId): Promise<number> {
  return SavedJobModel.countDocuments({ user: new Types.ObjectId(actor.id), ...(jobId ? { job: jobId } : {}) });
}

describe("saveJob and unsaveJob", () => {
  it("save an open job once, however often it is saved, and unsave it idempotently", async () => {
    const actor = await freelancerActor();
    const job = await createJob();
    const jobId = job._id.toHexString();

    expect(await saveJob(actor, jobId)).toEqual({ saved: true });
    expect(await saveJob(actor, jobId)).toEqual({ saved: true });
    await Promise.all([saveJob(actor, jobId), saveJob(actor, jobId), saveJob(actor, jobId)]);
    expect(await savedCount(actor, job._id)).toBe(1);
    expect((await SavedJobModel.findOne({ job: job._id }).lean())?.isDemo).toBe(false);

    expect(await unsaveJob(actor, jobId)).toEqual({ saved: false });
    expect(await unsaveJob(actor, jobId)).toEqual({ saved: false });
    expect(await unsaveJob(actor, "not-an-id")).toEqual({ saved: false });
    expect(await savedCount(actor)).toBe(0);
  });

  it("copy the demo flag when a demo freelancer saves a demo job", async () => {
    const actor = await freelancerActor(true);
    const job = await createJob({ isDemo: true });
    await saveJob(actor, job._id.toHexString());
    expect((await SavedJobModel.findOne({ job: job._id }).lean())?.isDemo).toBe(true);
  });

  it("keep real and demo data apart", async () => {
    const real = await freelancerActor();
    const demo = await freelancerActor(true);
    const demoJob = await createJob({ isDemo: true });
    const realJob = await createJob();

    await expect(saveJob(real, demoJob._id.toHexString())).rejects.toBeInstanceOf(DemoRestrictedError);
    await expect(saveJob(demo, realJob._id.toHexString())).rejects.toBeInstanceOf(DemoRestrictedError);
    expect(await SavedJobModel.countDocuments()).toBe(0);

    // While demo data is hidden, demo jobs do not exist for members.
    await setDemoMode(false);
    await expect(saveJob(real, demoJob._id.toHexString())).rejects.toBeInstanceOf(NotFoundError);
  });

  it("accept only open jobs the freelancer can see", async () => {
    const actor = await freelancerActor();
    for (const status of ["CLOSED", "FILLED"] as const) {
      const job = await createJob({ status });
      await expect(saveJob(actor, job._id.toHexString()), status).rejects.toBeInstanceOf(ConflictError);
    }
    const hidden = [
      await createJob({ status: "DRAFT", publishedAt: null }),
      await createJob({ status: "PAUSED" }),
      await createJob({ moderation: { status: "REMOVED", reason: "Spam" } }),
      await createJob({ deletedAt: new Date() }),
    ];
    for (const job of hidden) {
      await expect(saveJob(actor, job._id.toHexString()), job.status).rejects.toBeInstanceOf(NotFoundError);
    }
    await expect(saveJob(actor, "not-an-id")).rejects.toBeInstanceOf(NotFoundError);
    await expect(saveJob(actor, new Types.ObjectId().toHexString())).rejects.toBeInstanceOf(NotFoundError);
    expect(await savedCount(actor)).toBe(0);
  });

  it("let only invited freelancers save invite-only jobs", async () => {
    const job = await createJob({ visibility: "INVITE_ONLY" });
    const stranger = await freelancerActor();
    const invited = await freelancerActor();
    await createJobInvitation({ job: job._id, freelancer: new Types.ObjectId(invited.id) });

    await expect(saveJob(stranger, job._id.toHexString())).rejects.toBeInstanceOf(NotFoundError);
    expect(await saveJob(invited, job._id.toHexString())).toEqual({ saved: true });
  });

  it("refuse accounts that are not freelancers", async () => {
    const job = await createJob();
    for (const user of [await createClientUser(), await createAdminUser()]) {
      const actor = actorFromUser(user);
      await expect(saveJob(actor, job._id.toHexString())).rejects.toBeInstanceOf(ForbiddenError);
      await expect(unsaveJob(actor, job._id.toHexString())).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(await SavedJobModel.countDocuments()).toBe(0);
  });

  it("unsave a job whatever its state now", async () => {
    const actor = await freelancerActor();
    const job = await createJob();
    await saveJob(actor, job._id.toHexString());
    await JobModel.updateOne({ _id: job._id }, { $set: { status: "CLOSED", deletedAt: new Date() } });
    await unsaveJob(actor, job._id.toHexString());
    expect(await savedCount(actor)).toBe(0);
  });
});

describe("listSavedJobs", () => {
  it("lists saved jobs newest first, as they are now", async () => {
    const user = await createFreelancerUser();
    const viewer = actorFromUser(user);
    const open = await createJob({ title: "Open saved job" });
    const closed = await createJob({ title: "Closed saved job", status: "CLOSED" });
    const paused = await createJob({ title: "Paused saved job", status: "PAUSED" });
    const inviteOnly = await createJob({ title: "Invite only saved job", visibility: "INVITE_ONLY" });
    const removed = await createJob({ title: "Removed saved job", moderation: { status: "REMOVED", reason: "Spam" } });
    const deleted = await createJob({ title: "Deleted saved job", deletedAt: new Date() });
    const missingJobId = new Types.ObjectId();
    const entries = [open._id, closed._id, paused._id, inviteOnly._id, removed._id, deleted._id, missingJobId];
    for (const [index, job] of entries.entries()) {
      await createSavedJob({ user: user._id, job, createdAt: daysAgo(index + 1) });
    }
    // Someone else's saved job is not listed.
    await createSavedJob({ job: open._id });

    const page = await listSavedJobs(viewer, { page: 1, pageSize: 20 });
    expect(page.total).toBe(7);
    expect(page.items.map((item) => item.jobId)).toEqual(entries.map((id) => id.toHexString()));
    expect(page.items.map((item) => [item.job?.title ?? null, item.viewable])).toEqual([
      ["Open saved job", true],
      ["Closed saved job", true],
      ["Paused saved job", false],
      ["Invite only saved job", false],
      [null, false],
      [null, false],
      [null, false],
    ]);
    const first = await SavedJobModel.findOne({ user: user._id, job: open._id }).lean();
    expect(page.items[0]).toMatchObject({ id: first?._id.toHexString(), savedAt: first?.createdAt.toISOString() });

    const second = await listSavedJobs(viewer, { page: 2, pageSize: 3 });
    expect(second.items.map((item) => item.jobId)).toEqual(entries.slice(3, 6).map((id) => id.toHexString()));
    expect(second.totalPages).toBe(3);
  });

  it("shows invite-only jobs as viewable to invited freelancers and hides demo jobs while demo mode is off", async () => {
    const user = await createFreelancerUser();
    const inviteOnly = await createJob({ visibility: "INVITE_ONLY" });
    await createJobInvitation({ job: inviteOnly._id, freelancer: user._id });
    const sample = await createJob({ isDemo: true });
    await createSavedJob({ user: user._id, job: inviteOnly._id, createdAt: daysAgo(1) });
    await createSavedJob({ user: user._id, job: sample._id, createdAt: daysAgo(2), isDemo: true });

    const before = await listSavedJobs(actorFromUser(user), { page: 1, pageSize: 20 });
    expect(before.items.map((item) => item.viewable)).toEqual([true, true]);

    await setDemoMode(false);
    const after = await listSavedJobs(actorFromUser(user), { page: 1, pageSize: 20 });
    expect(after.items.map((item) => [item.jobId, item.job === null, item.viewable])).toEqual([
      [inviteOnly._id.toHexString(), false, true],
      [sample._id.toHexString(), true, false],
    ]);
  });

  it("is empty for accounts that are not freelancers", async () => {
    const client = await createClientUser();
    await createSavedJob({ user: client._id });
    expect((await listSavedJobs(actorFromUser(client), { page: 1, pageSize: 20 })).items).toEqual([]);
  });
});

describe("getSavedJobIds", () => {
  it("returns which of the given jobs the freelancer saved", async () => {
    const user = await createFreelancerUser();
    const saved = await createJob();
    const notSaved = await createJob();
    await createSavedJob({ user: user._id, job: saved._id });
    await createSavedJob({ job: notSaved._id });

    const ids = [saved._id.toHexString(), notSaved._id.toHexString(), "not-an-id"];
    expect([...(await getSavedJobIds(actorFromUser(user), ids))]).toEqual([saved._id.toHexString()]);
    expect((await getSavedJobIds(null, ids)).size).toBe(0);
    expect((await getSavedJobIds(actorFromUser(await createClientUser()), ids)).size).toBe(0);
    expect((await getSavedJobIds(actorFromUser(user), [])).size).toBe(0);
  });
});
