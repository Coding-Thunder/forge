import { describe, expect, it } from "vitest";
import { saveJobAction, unsaveJobAction } from "@/server/actions/saved-jobs";
import { startSupportView } from "@/server/auth/support-view";
import { toObjectId } from "@/server/db/dto";
import { SavedJobModel } from "@/server/models/saved-job";
import { UserModel } from "@/server/models/user";
import { actorFromUser, createJob, createPlatformSettings, createSavedJob, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { getRevalidatedPaths } from "../../helpers/next";
import { createPasswordUser, signIn, type PasswordUser } from "../auth/helpers";

setupTestDatabase();

async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}): Promise<PasswordUser> {
  const user = await createPasswordUser({ role: "FREELANCER", ...options });
  await signIn(user.email);
  return user;
}

describe("saveJobAction and unsaveJobAction", () => {
  it("let a member save and unsave a job, refreshing the saved-job pages", async () => {
    const user = await signedIn();
    const job = await createJob();
    const jobId = job._id.toHexString();

    expect(await saveJobAction({ jobId })).toEqual({ ok: true, data: { saved: true }, message: "Job saved." });
    expect(await SavedJobModel.countDocuments({ user: toObjectId(user.userId), job: job._id })).toBe(1);
    expect(getRevalidatedPaths()).toEqual(expect.arrayContaining(["/dashboard/saved-jobs", "/dashboard/jobs"]));

    expect(await unsaveJobAction({ jobId })).toEqual({ ok: true, data: { saved: false }, message: "Removed from saved jobs." });
    expect(await SavedJobModel.countDocuments({ job: job._id })).toBe(0);
  });

  it("let a complimentary member and a demo account use saved jobs", async () => {
    await signedIn({ membership: "complimentary" });
    const job = await createJob();
    expect(await saveJobAction({ jobId: job._id.toHexString() })).toMatchObject({ ok: true });

    // Demo accounts sign in only as showcase accounts while showcase logins are on.
    await createPlatformSettings({ features: { showcaseLogins: true } });
    await signedIn({ isDemo: true, isShowcase: true });
    const sample = await createJob({ isDemo: true });
    expect(await saveJobAction({ jobId: sample._id.toHexString() })).toMatchObject({ ok: true });
  });

  describe.each<MembershipFixture>(["none", "pending", "failed", "expired", "refunded", "revoked"])(
    "Payment Shield: membership %s",
    (membership) => {
      it("refuses to save a job and stores nothing", async () => {
        await signedIn({ membership });
        const job = await createJob();

        const result = await saveJobAction({ jobId: job._id.toHexString() });
        expect(result).toMatchObject({ ok: false, error: { code: "MEMBERSHIP_REQUIRED" } });
        expect(await SavedJobModel.countDocuments()).toBe(0);
        expect(getRevalidatedPaths()).toEqual([]);
      });

      it("refuses to unsave a job and keeps it saved", async () => {
        const user = await signedIn({ membership });
        const saved = await createSavedJob({ user: toObjectId(user.userId) });

        const result = await unsaveJobAction({ jobId: saved.job.toHexString() });
        expect(result).toMatchObject({ ok: false, error: { code: "MEMBERSHIP_REQUIRED" } });
        expect(await SavedJobModel.exists({ _id: saved._id })).not.toBeNull();
        expect(getRevalidatedPaths()).toEqual([]);
      });
    },
  );

  it("require a signed-in freelancer", async () => {
    const job = await createJob();
    const jobId = job._id.toHexString();
    expect(await saveJobAction({ jobId })).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });

    await signedIn({ role: "CLIENT" });
    expect(await saveJobAction({ jobId })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await unsaveJobAction({ jobId })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await SavedJobModel.countDocuments()).toBe(0);
  });

  it("validate the job id and report jobs that cannot be saved", async () => {
    await signedIn();
    expect(await saveJobAction({ jobId: "not-an-id" })).toMatchObject({ ok: false, error: { code: "VALIDATION" } });

    const closed = await createJob({ status: "CLOSED" });
    expect(await saveJobAction({ jobId: closed._id.toHexString() })).toEqual({
      ok: false,
      error: { code: "CONFLICT", message: "Only open jobs can be saved." },
    });
    const draft = await createJob({ status: "DRAFT", publishedAt: null });
    expect(await saveJobAction({ jobId: draft._id.toHexString() })).toEqual({
      ok: false,
      error: { code: "NOT_FOUND", message: "This job is not available." },
    });
    const sample = await createJob({ isDemo: true });
    expect(await saveJobAction({ jobId: sample._id.toHexString() })).toMatchObject({
      ok: false,
      error: { code: "DEMO_RESTRICTED" },
    });
    expect(await SavedJobModel.countDocuments()).toBe(0);
  });

  it("change nothing during a support view", async () => {
    const target = await createPasswordUser({ role: "FREELANCER" });
    const saved = await createSavedJob({ user: toObjectId(target.userId) });
    const admin = await signedIn({ role: "ADMIN" });
    const adminDoc = await UserModel.findById(admin.userId).orFail();
    await startSupportView(actorFromUser(adminDoc), target.userId, "Checking the saved jobs a member reported missing.");
    const job = await createJob();

    expect(await saveJobAction({ jobId: job._id.toHexString() })).toMatchObject({ ok: false, error: { code: "READ_ONLY" } });
    expect(await unsaveJobAction({ jobId: saved.job.toHexString() })).toMatchObject({ ok: false, error: { code: "READ_ONLY" } });
    expect(await SavedJobModel.countDocuments({ user: toObjectId(target.userId) })).toBe(1);
  });
});
