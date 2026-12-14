import { describe, expect, it, vi } from "vitest";
import { respondToInvitationAction, sendInvitationAction } from "@/server/actions/invitations";
import {
  closeJobAction,
  createJobAction,
  deleteDraftAction,
  pauseJobAction,
  publishJobAction,
  reopenJobAction,
  updateJobAction,
} from "@/server/actions/jobs";
import { toObjectId } from "@/server/db/dto";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { NotificationModel } from "@/server/models/notification";
import {
  createFreelancerProfile,
  createJob,
  createJobInvitation,
  createPlatformSettings,
  type MembershipFixture,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { getRevalidatedPaths } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";
import { createJobTaxonomy, freelancerMember, jobForm } from "./helpers";

// Messaging (F6) is another slice; sending an invitation only needs its §22 functions.
vi.mock("@/server/services/messaging/service", () => ({
  ensureConversation: vi.fn(async () => ({ conversationId: "64b7f0c2a1b2c3d4e5f60799" })),
  postSystemMessage: vi.fn(async () => undefined),
}));

setupTestDatabase();

/** Membership states without access (§18): every marketplace action must refuse them. */
const WITHOUT_ACCESS = ["none", "pending", "failed", "expired"] as const satisfies readonly MembershipFixture[];
const MEMBERSHIP_REQUIRED = { ok: false, error: { code: "MEMBERSHIP_REQUIRED" } };

async function signedIn(role: "CLIENT" | "FREELANCER", membership: MembershipFixture, emailVerified = true) {
  const account = await createPasswordUser({ role, membership, emailVerified });
  await signIn(account.email);
  return { ...account, id: toObjectId(account.userId) };
}

async function statusOf(jobId: Parameters<typeof JobModel.findById>[0]) {
  return (await JobModel.findById(jobId).orFail().lean()).status;
}

describe.each(WITHOUT_ACCESS)("a client whose membership is %s", (membership) => {
  it("can't post, edit, publish, pause, reopen, close or delete jobs, or invite freelancers", async () => {
    const client = await signedIn("CLIENT", membership);
    const taxonomy = await createJobTaxonomy();
    const open = await createJob({ client: client.id });
    const draft = await createJob({ client: client.id, status: "DRAFT", publishedAt: null });
    const paused = await createJob({ client: client.id, status: "PAUSED" });
    const freelancer = await freelancerMember();

    const results = [
      await createJobAction({ ...jobForm(taxonomy), publish: true }),
      await createJobAction({ ...jobForm(taxonomy), publish: false }),
      await updateJobAction({ jobId: open._id.toHexString(), ...jobForm(taxonomy, { title: "A new title for the open job" }) }),
      await publishJobAction({ jobId: draft._id.toHexString() }),
      await pauseJobAction({ jobId: open._id.toHexString() }),
      await reopenJobAction({ jobId: paused._id.toHexString() }),
      await closeJobAction({ jobId: open._id.toHexString() }),
      await deleteDraftAction({ jobId: draft._id.toHexString() }),
      await sendInvitationAction({ jobId: open._id.toHexString(), freelancerId: freelancer.id, message: null }),
    ];
    for (const result of results) expect(result).toMatchObject(MEMBERSHIP_REQUIRED);

    expect(await JobModel.countDocuments()).toBe(3);
    expect((await JobModel.findById(open._id).orFail().lean()).title).toBe(open.title);
    expect(await statusOf(open._id)).toBe("OPEN");
    expect(await statusOf(draft._id)).toBe("DRAFT");
    expect(await statusOf(paused._id)).toBe("PAUSED");
    expect(await JobInvitationModel.countDocuments()).toBe(0);
    expect(await NotificationModel.countDocuments()).toBe(0);
    expect(getRevalidatedPaths()).toEqual([]);
  });
});

describe.each(WITHOUT_ACCESS)("a freelancer whose membership is %s", (membership) => {
  it("can't accept or decline invitations", async () => {
    const freelancer = await signedIn("FREELANCER", membership);
    const invitation = await createJobInvitation({ freelancer: freelancer.id });

    for (const response of ["ACCEPT", "DECLINE"] as const) {
      expect(await respondToInvitationAction({ invitationId: invitation._id.toHexString(), response })).toMatchObject(
        MEMBERSHIP_REQUIRED,
      );
    }
    const stored = await JobInvitationModel.findById(invitation._id).orFail().lean();
    expect(stored.status).toBe("PENDING");
    expect(stored.respondedAt).toBeNull();
    expect(await NotificationModel.countDocuments()).toBe(0);
  });
});

describe("Payment Shield order and the member path", () => {
  it("reports a missing membership before the open-job limit, and the limit to members", async () => {
    await createPlatformSettings({ plans: { member: { clientOpenJobs: 1 } } });
    const taxonomy = await createJobTaxonomy();

    const lapsed = await signedIn("CLIENT", "expired");
    await createJob({ client: lapsed.id });
    expect(await createJobAction({ ...jobForm(taxonomy), publish: true })).toMatchObject(MEMBERSHIP_REQUIRED);

    const member = await signedIn("CLIENT", "active");
    await createJob({ client: member.id });
    expect(await createJobAction({ ...jobForm(taxonomy), publish: true })).toMatchObject({
      ok: false,
      error: { code: "PLAN_LIMIT" },
    });
    expect(await JobModel.countDocuments({ client: member.id })).toBe(1);
    expect(await createJobAction({ ...jobForm(taxonomy), publish: false })).toMatchObject({
      ok: true,
      data: { status: "DRAFT" },
      message: "Draft saved.",
    });
  });

  it("lets an unverified member save drafts but not publish", async () => {
    const taxonomy = await createJobTaxonomy();
    const client = await signedIn("CLIENT", "active", false);
    expect(await createJobAction({ ...jobForm(taxonomy), publish: true })).toMatchObject({
      ok: false,
      error: { code: "EMAIL_NOT_VERIFIED" },
    });
    const draft = await createJobAction({ ...jobForm(taxonomy), publish: false });
    if (!draft.ok) throw new Error(`Saving the draft failed: ${draft.error.code}`);
    expect(await publishJobAction({ jobId: draft.data.jobId })).toMatchObject({ ok: false, error: { code: "EMAIL_NOT_VERIFIED" } });
    expect(await statusOf(draft.data.jobId)).toBe("DRAFT");
    expect(await JobModel.countDocuments({ client: client.id })).toBe(1);
  });

  it("lets members post a job, invite a freelancer and have the invitation accepted", async () => {
    const taxonomy = await createJobTaxonomy();
    const freelancer = await createPasswordUser({ role: "FREELANCER" });
    await createFreelancerProfile({ user: toObjectId(freelancer.userId) });
    const client = await signedIn("CLIENT", "active");

    const created = await createJobAction({ ...jobForm(taxonomy), publish: true });
    if (!created.ok) throw new Error(`Publishing failed: ${created.error.code}`);
    expect(created).toMatchObject({ data: { status: "OPEN" }, message: "Job published." });
    expect(getRevalidatedPaths()).toEqual(
      expect.arrayContaining(["/client/jobs", `/client/jobs/${created.data.jobId}`, `/jobs/${created.data.slug}`]),
    );

    const sent = await sendInvitationAction({
      jobId: created.data.jobId,
      freelancerId: freelancer.userId,
      message: "Would you like to send a proposal?",
    });
    if (!sent.ok) throw new Error(`Inviting failed: ${sent.error.code}`);
    expect(sent.message).toBe("Invitation sent.");

    await signIn(freelancer.email);
    const accepted = await respondToInvitationAction({ invitationId: sent.data.invitationId, response: "ACCEPT" });
    expect(accepted).toMatchObject({
      ok: true,
      data: {
        status: "ACCEPTED",
        applyHref: `/jobs/${created.data.slug}/apply?invitation=${sent.data.invitationId}`,
      },
    });

    await signIn(client.email);
    expect(await pauseJobAction({ jobId: created.data.jobId })).toMatchObject({ ok: true, data: { status: "PAUSED" } });
  });
});
