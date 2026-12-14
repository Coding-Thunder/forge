import { describe, expect, it } from "vitest";
import {
  rejectProposalAction,
  setClientNoteAction,
  shortlistProposalAction,
  submitProposalAction,
  unshortlistProposalAction,
  updateProposalAction,
  withdrawProposalAction,
} from "@/server/actions/proposals";
import { toObjectId } from "@/server/db/dto";
import { JobModel } from "@/server/models/job";
import { NotificationModel } from "@/server/models/notification";
import { ProposalModel } from "@/server/models/proposal";
import { createJob, createPlatformSettings, createProposal, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { getRevalidatedPaths } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";
import { COVER_LETTER, proposalForm } from "../jobs/helpers";

setupTestDatabase();

/** Membership states without access (§18): every marketplace action must refuse them. */
const WITHOUT_ACCESS = ["none", "pending", "failed", "expired"] as const satisfies readonly MembershipFixture[];
const MEMBERSHIP_REQUIRED = { ok: false, error: { code: "MEMBERSHIP_REQUIRED" } };

async function signedIn(role: "CLIENT" | "FREELANCER", membership: MembershipFixture) {
  const account = await createPasswordUser({ role, membership });
  await signIn(account.email);
  return { ...account, id: toObjectId(account.userId) };
}

describe.each(WITHOUT_ACCESS)("a freelancer whose membership is %s", (membership) => {
  it("can't send, edit or withdraw proposals", async () => {
    const freelancer = await signedIn("FREELANCER", membership);
    const job = await createJob();
    const existing = await createProposal({ freelancer: freelancer.id });
    const proposalId = existing._id.toHexString();

    const results = [
      await submitProposalAction(proposalForm(job._id)),
      await updateProposalAction({
        proposalId,
        coverLetter: COVER_LETTER,
        bidAmount: "30000",
        deliveryDays: "14",
        portfolioRefs: [],
        attachmentIds: [],
      }),
      await withdrawProposalAction({ proposalId, reason: "My plans changed." }),
    ];
    for (const result of results) expect(result).toMatchObject(MEMBERSHIP_REQUIRED);

    expect(await ProposalModel.countDocuments()).toBe(1);
    const stored = await ProposalModel.findById(existing._id).orFail().lean();
    expect(stored).toMatchObject({ status: "SUBMITTED", bidAmount: 3_500_000, deliveryDays: 21 });
    expect(stored.statusHistory).toHaveLength(1);
    expect((await JobModel.findById(job._id).orFail().lean()).proposalCount).toBe(0);
    expect(await NotificationModel.countDocuments()).toBe(0);
    expect(getRevalidatedPaths()).toEqual([]);
  });
});

describe.each(WITHOUT_ACCESS)("a client whose membership is %s", (membership) => {
  it("can't shortlist, decline or annotate proposals", async () => {
    const client = await signedIn("CLIENT", membership);
    const job = await createJob({ client: client.id });
    const proposal = await createProposal({ job: job._id });
    const proposalId = proposal._id.toHexString();

    const results = [
      await shortlistProposalAction({ proposalId }),
      await unshortlistProposalAction({ proposalId }),
      await rejectProposalAction({ proposalId, message: "We went with another freelancer." }),
      await setClientNoteAction({ proposalId, note: "Follow up next week." }),
    ];
    for (const result of results) expect(result).toMatchObject(MEMBERSHIP_REQUIRED);

    const stored = await ProposalModel.findById(proposal._id).orFail().lean();
    expect(stored).toMatchObject({ status: "SUBMITTED", clientNote: null });
    expect(stored.statusHistory).toHaveLength(1);
    expect(await NotificationModel.countDocuments()).toBe(0);
  });
});

describe("Payment Shield order and the member path", () => {
  it("reports a missing membership before the monthly allowance, and the allowance to members", async () => {
    await createPlatformSettings({ plans: { member: { freelancerProposalsPerMonth: 1 } } });
    const job = await createJob();

    const lapsed = await signedIn("FREELANCER", "failed");
    await createProposal({ freelancer: lapsed.id });
    expect(await submitProposalAction(proposalForm(job._id))).toMatchObject(MEMBERSHIP_REQUIRED);

    const member = await signedIn("FREELANCER", "active");
    await createProposal({ freelancer: member.id });
    expect(await submitProposalAction(proposalForm(job._id))).toMatchObject({ ok: false, error: { code: "PLAN_LIMIT" } });

    expect(await ProposalModel.countDocuments({ job: job._id })).toBe(0);
    expect((await JobModel.findById(job._id).orFail().lean()).proposalCount).toBe(0);
  });

  it("lets a member send a proposal and the member client shortlist it", async () => {
    const clientAccount = await createPasswordUser({ role: "CLIENT" });
    const job = await createJob({ client: toObjectId(clientAccount.userId) });
    await signedIn("FREELANCER", "active");

    const sent = await submitProposalAction(proposalForm(job._id));
    if (!sent.ok) throw new Error(`Sending failed: ${sent.error.code}`);
    expect(sent).toMatchObject({ message: "Proposal sent.", data: { jobId: job._id.toHexString(), reapplied: false } });
    expect(getRevalidatedPaths()).toEqual(
      expect.arrayContaining(["/dashboard/applications", `/dashboard/applications/${sent.data.proposalId}`, `/client/jobs/${job._id.toHexString()}`]),
    );
    expect(await submitProposalAction(proposalForm(job._id))).toMatchObject({ ok: false, error: { code: "CONFLICT" } });

    await signIn(clientAccount.email);
    expect(await shortlistProposalAction({ proposalId: sent.data.proposalId })).toMatchObject({
      ok: true,
      data: { status: "SHORTLISTED" },
      message: "Added to your shortlist.",
    });
    expect(await setClientNoteAction({ proposalId: sent.data.proposalId, note: "Strong fit." })).toMatchObject({ ok: true });
    expect(await ProposalModel.findById(sent.data.proposalId).orFail().lean()).toMatchObject({
      status: "SHORTLISTED",
      clientNote: "Strong fit.",
    });
  });
});
