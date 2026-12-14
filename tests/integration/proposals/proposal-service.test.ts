import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { updateProposalSchema, type UpdateProposalInput } from "@/lib/validation/proposals";
import { countProposalsThisMonth } from "@/server/billing/entitlements";
import { withTransaction } from "@/server/db/transaction";
import {
  ConflictError,
  DemoRestrictedError,
  EmailNotVerifiedError,
  ForbiddenError,
  MembershipRequiredError,
  NotFoundError,
  PlanLimitError,
  ValidationError,
} from "@/server/errors";
import { FileModel } from "@/server/models/file";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { NotificationModel } from "@/server/models/notification";
import { ProposalModel } from "@/server/models/proposal";
import { getFreelancerProposal } from "@/server/services/proposals/read";
import {
  ALREADY_APPLIED_MESSAGE,
  acceptProposalForContract,
  getProposalForHire,
  rejectProposal,
  revertAcceptedProposal,
  setClientNote,
  shortlistProposal,
  submitProposal,
  unshortlistProposal,
  updateProposal,
  withdrawProposal,
} from "@/server/services/proposals/service";
import {
  createJob,
  createJobInvitation,
  createPlatformSettings,
  createPortfolioProject,
  createProposal,
  daysFromNow,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import {
  COVER_LETTER,
  clientMember,
  freelancerMember,
  notificationsOf,
  proposalValues,
  uploadedFile,
} from "../jobs/helpers";

setupTestDatabase();

async function proposalSetup() {
  const client = await clientMember();
  const job = await createJob({ client: client.user._id });
  const freelancer = await freelancerMember();
  return { client, job, freelancer, jobId: job._id.toHexString() };
}

async function proposalById(id: Types.ObjectId | string) {
  return ProposalModel.findById(id).orFail().lean();
}

async function proposalCountOf(jobId: Types.ObjectId | string): Promise<number> {
  return (await JobModel.findById(jobId).orFail().lean()).proposalCount;
}

function editValues(proposalId: string, overrides: { bidAmount?: string; deliveryDays?: string } = {}): UpdateProposalInput {
  return updateProposalSchema.parse({
    proposalId,
    coverLetter: COVER_LETTER,
    bidAmount: overrides.bidAmount ?? "35000",
    deliveryDays: overrides.deliveryDays ?? "21",
    portfolioRefs: [],
    attachmentIds: [],
  });
}

function fieldErrorsOf(error: unknown): Record<string, string[]> {
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).fieldErrors ?? {};
}

describe("submitProposal", () => {
  it("sends a proposal, counts it and tells the client", async () => {
    const { client, job, freelancer, jobId } = await proposalSetup();

    const result = await submitProposal(freelancer.actor, proposalValues(job._id));
    expect(result).toEqual({ proposalId: expect.any(String), jobId, reapplied: false });
    const proposal = await proposalById(result.proposalId);
    expect(proposal).toMatchObject({
      status: "SUBMITTED",
      coverLetter: COVER_LETTER,
      bidAmount: 3_500_000,
      bidType: "FIXED",
      deliveryDays: 21,
      invitation: null,
      contract: null,
      clientNote: null,
      isDemo: false,
    });
    expect(proposal.client.toHexString()).toBe(client.id);
    expect(proposal.statusHistory.map((entry) => [entry.status, entry.by.toHexString()])).toEqual([["SUBMITTED", freelancer.id]]);
    expect(await proposalCountOf(job._id)).toBe(1);

    const notices = await notificationsOf(client.user._id, "PROPOSAL_RECEIVED");
    expect(notices).toHaveLength(1);
    expect(notices[0]?.link).toBe(`/client/jobs/${jobId}?tab=applicants&proposal=${result.proposalId}`);
    expect(notices[0]?.body).toContain("₹35,000");
  });

  it("bids in the job's budget type", async () => {
    const { client, freelancer } = await proposalSetup();
    const hourlyJob = await createJob({ client: client.user._id, budgetType: "HOURLY", budgetMin: 50_000, budgetMax: 150_000 });

    const result = await submitProposal(freelancer.actor, proposalValues(hourlyJob._id, { bidAmount: "900" }));
    expect(await proposalById(result.proposalId)).toMatchObject({ bidType: "HOURLY", bidAmount: 90_000 });
    const [notice] = await notificationsOf(client.user._id, "PROPOSAL_RECEIVED");
    expect(notice?.body).toContain("₹900 an hour");
  });

  it("refuses a second proposal for the same job, including two sent at once", async () => {
    const { job, freelancer } = await proposalSetup();
    await submitProposal(freelancer.actor, proposalValues(job._id));
    const second = await catchError(submitProposal(freelancer.actor, proposalValues(job._id)));
    expect(second).toBeInstanceOf(ConflictError);
    expect((second as ConflictError).message).toBe(ALREADY_APPLIED_MESSAGE);

    const racer = await freelancerMember();
    const outcomes = await Promise.allSettled([
      submitProposal(racer.actor, proposalValues(job._id)),
      submitProposal(racer.actor, proposalValues(job._id, { bidAmount: "34000" })),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    const failures = outcomes.flatMap((outcome) => (outcome.status === "rejected" ? [outcome.reason] : []));
    expect(failures).toHaveLength(1);
    expect(failures[0]).toBeInstanceOf(ConflictError);
    expect(await ProposalModel.countDocuments({ job: job._id })).toBe(2);
    expect(await proposalCountOf(job._id)).toBe(2);
  });

  it("reuses the withdrawn proposal when the freelancer applies again", async () => {
    const { job, freelancer, jobId } = await proposalSetup();
    const first = await submitProposal(freelancer.actor, proposalValues(job._id));
    await withdrawProposal(freelancer.actor, { proposalId: first.proposalId, reason: null });
    expect(await proposalCountOf(job._id)).toBe(0);

    const again = await submitProposal(freelancer.actor, proposalValues(job._id, { bidAmount: "30000", deliveryDays: "14" }));
    expect(again).toEqual({ proposalId: first.proposalId, jobId, reapplied: true });
    const proposal = await proposalById(first.proposalId);
    expect(proposal).toMatchObject({ status: "SUBMITTED", bidAmount: 3_000_000, deliveryDays: 14 });
    expect(proposal.statusHistory.map((entry) => entry.status)).toEqual(["SUBMITTED", "WITHDRAWN", "SUBMITTED"]);
    expect(await proposalCountOf(job._id)).toBe(1);
    expect(await ProposalModel.countDocuments()).toBe(1);
  });

  it("takes proposals only for open jobs in the freelancer's realm that are not their own", async () => {
    const freelancer = await freelancerMember();
    const closed = await createJob({ status: "CLOSED" });
    const paused = await createJob({ status: "PAUSED" });
    const draft = await createJob({ status: "DRAFT", publishedAt: null });
    const removed = await createJob({ moderation: { status: "REMOVED", reason: "Asked for payment outside FORGE." } });
    const deleted = await createJob({ deletedAt: new Date() });
    const sample = await createJob({ isDemo: true });
    const own = await createJob({ client: freelancer.user._id });

    for (const job of [closed, paused, draft]) {
      expect(await catchError(submitProposal(freelancer.actor, proposalValues(job._id)))).toBeInstanceOf(ConflictError);
    }
    for (const id of [removed._id, deleted._id, new Types.ObjectId()]) {
      expect(await catchError(submitProposal(freelancer.actor, proposalValues(id)))).toBeInstanceOf(NotFoundError);
    }
    expect(await catchError(submitProposal(freelancer.actor, proposalValues(sample._id)))).toBeInstanceOf(DemoRestrictedError);
    expect(await catchError(submitProposal(freelancer.actor, proposalValues(own._id)))).toBeInstanceOf(ForbiddenError);

    const demoFreelancer = await freelancerMember({ isDemo: true });
    const real = await createJob();
    expect(await catchError(submitProposal(demoFreelancer.actor, proposalValues(real._id)))).toBeInstanceOf(DemoRestrictedError);
    expect(await submitProposal(demoFreelancer.actor, proposalValues(sample._id))).toMatchObject({ reapplied: false });

    expect(await ProposalModel.countDocuments({ freelancer: freelancer.user._id })).toBe(0);
    expect(await NotificationModel.countDocuments({ type: "PROPOSAL_RECEIVED", isDemo: false })).toBe(0);
  });

  it("takes proposals for invite-only jobs from invited freelancers only", async () => {
    const client = await clientMember();
    const job = await createJob({ client: client.user._id, visibility: "INVITE_ONLY" });

    const uninvited = await freelancerMember();
    expect(await catchError(submitProposal(uninvited.actor, proposalValues(job._id)))).toBeInstanceOf(ForbiddenError);

    const lapsed = await freelancerMember();
    const expired = await createJobInvitation({ job: job._id, freelancer: lapsed.user._id, expiresAt: daysFromNow(-1) });
    expect(await catchError(submitProposal(lapsed.actor, proposalValues(job._id)))).toBeInstanceOf(ForbiddenError);
    expect((await JobInvitationModel.findById(expired._id).orFail().lean()).status).toBe("EXPIRED");

    const invited = await freelancerMember();
    const invitation = await createJobInvitation({ job: job._id, freelancer: invited.user._id });
    const result = await submitProposal(invited.actor, proposalValues(job._id, { invitationId: invitation._id.toHexString() }));
    expect((await proposalById(result.proposalId)).invitation?.toHexString()).toBe(invitation._id.toHexString());
    const accepted = await JobInvitationModel.findById(invitation._id).orFail().lean();
    expect(accepted.status).toBe("ACCEPTED");
    expect(accepted.respondedAt).toBeInstanceOf(Date);
    expect(await ProposalModel.countDocuments()).toBe(1);
  });

  it("checks the role, the verified email, membership and the monthly allowance", async () => {
    const job = await createJob();
    const client = await clientMember();
    const unverified = await freelancerMember({ emailVerified: false });
    const lapsed = await freelancerMember({ membership: "expired" });

    expect(await catchError(submitProposal(client.actor, proposalValues(job._id)))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(submitProposal(unverified.actor, proposalValues(job._id)))).toBeInstanceOf(EmailNotVerifiedError);
    expect(await catchError(submitProposal(lapsed.actor, proposalValues(job._id)))).toBeInstanceOf(MembershipRequiredError);

    await createPlatformSettings({ plans: { member: { freelancerProposalsPerMonth: 1 } } });
    const busy = await freelancerMember();
    await createProposal({ freelancer: busy.user._id });
    expect(await catchError(submitProposal(busy.actor, proposalValues(job._id)))).toBeInstanceOf(PlanLimitError);

    expect(await ProposalModel.countDocuments({ job: job._id })).toBe(0);
    expect(await proposalCountOf(job._id)).toBe(0);
  });

  it("attaches only the freelancer's own portfolio projects and files", async () => {
    const { job, freelancer } = await proposalSetup();
    const mine = await createPortfolioProject({ freelancer: freelancer.user._id });
    const theirs = await createPortfolioProject();
    const deleted = await createPortfolioProject({ freelancer: freelancer.user._id, deletedAt: new Date() });
    const plan = await uploadedFile(freelancer.user._id, "PROPOSAL_ATTACHMENT", "plan.pdf");
    const theirFile = await uploadedFile(theirs.freelancer, "PROPOSAL_ATTACHMENT");

    for (const project of [theirs, deleted]) {
      const error = await catchError(
        submitProposal(freelancer.actor, proposalValues(job._id, { portfolioRefs: [project._id.toHexString()] })),
      );
      expect(fieldErrorsOf(error)).toHaveProperty("portfolioRefs");
    }
    const fileError = await catchError(
      submitProposal(freelancer.actor, proposalValues(job._id, { attachmentIds: [theirFile._id.toHexString()] })),
    );
    expect(fieldErrorsOf(fileError)).toHaveProperty("attachmentIds");
    expect(await ProposalModel.countDocuments()).toBe(0);

    const result = await submitProposal(
      freelancer.actor,
      proposalValues(job._id, { portfolioRefs: [mine._id.toHexString()], attachmentIds: [plan._id.toHexString()] }),
    );
    const proposal = await proposalById(result.proposalId);
    expect(proposal.portfolioRefs.map(String)).toEqual([mine._id.toHexString()]);
    expect(proposal.attachments.map((file) => file.name)).toEqual(["plan.pdf"]);
    const file = await FileModel.findById(plan._id).orFail().lean();
    expect(file.contexts.map((context) => [context.type, context.id.toHexString()])).toEqual([["PROPOSAL", result.proposalId]]);
  });
});

describe("updateProposal and withdrawProposal", () => {
  it("edits a proposal until the client acts on it", async () => {
    const { client, job, freelancer } = await proposalSetup();
    const { proposalId } = await submitProposal(freelancer.actor, proposalValues(job._id));

    await updateProposal(freelancer.actor, editValues(proposalId, { bidAmount: "32000", deliveryDays: "18" }));
    expect(await proposalById(proposalId)).toMatchObject({ status: "SUBMITTED", bidAmount: 3_200_000, deliveryDays: 18 });
    const notices = await notificationsOf(client.user._id, "SYSTEM");
    expect(notices.map((notice) => notice.title)).toEqual(["A proposal was updated"]);
    expect(notices[0]?.body).toContain("₹32,000");

    const someoneElse = await freelancerMember();
    expect(await catchError(updateProposal(someoneElse.actor, editValues(proposalId)))).toBeInstanceOf(NotFoundError);
    await shortlistProposal(client.actor, proposalId);
    expect(await catchError(updateProposal(freelancer.actor, editValues(proposalId)))).toBeInstanceOf(ConflictError);
    expect((await proposalById(proposalId)).bidAmount).toBe(3_200_000);
  });

  it("withdraws proposals still under review and tells the client", async () => {
    const { client, job, freelancer } = await proposalSetup();
    const { proposalId } = await submitProposal(freelancer.actor, proposalValues(job._id));

    const result = await withdrawProposal(freelancer.actor, { proposalId, reason: "I took on another project." });
    expect(result).toEqual({ proposalId, jobId: job._id.toHexString() });
    const stored = await proposalById(proposalId);
    expect(stored.status).toBe("WITHDRAWN");
    expect(stored.statusHistory.map((entry) => entry.status)).toEqual(["SUBMITTED", "WITHDRAWN"]);
    expect(await proposalCountOf(job._id)).toBe(0);
    const notices = await notificationsOf(client.user._id, "PROPOSAL_WITHDRAWN");
    expect(notices).toHaveLength(1);
    expect(notices[0]?.body).toContain("Reason: I took on another project.");
    expect(await catchError(withdrawProposal(freelancer.actor, { proposalId, reason: null }))).toBeInstanceOf(ConflictError);

    const shortlister = await freelancerMember();
    const shortlisted = await createProposal({ job: job._id, freelancer: shortlister.user._id, status: "SHORTLISTED" });
    await withdrawProposal(shortlister.actor, { proposalId: shortlisted._id.toHexString(), reason: null });
    expect((await proposalById(shortlisted._id)).status).toBe("WITHDRAWN");
    expect(await proposalCountOf(job._id)).toBe(0);

    const declined = await freelancerMember();
    const rejected = await createProposal({ job: job._id, freelancer: declined.user._id, status: "REJECTED" });
    const rejectedId = rejected._id.toHexString();
    expect(await catchError(withdrawProposal(declined.actor, { proposalId: rejectedId, reason: null }))).toBeInstanceOf(ConflictError);
    expect(await catchError(withdrawProposal(client.actor, { proposalId: rejectedId, reason: null }))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(withdrawProposal(shortlister.actor, { proposalId: rejectedId, reason: null }))).toBeInstanceOf(NotFoundError);
    expect((await proposalById(rejected._id)).status).toBe("REJECTED");
  });
});

describe("client review", () => {
  it("shortlists, moves back and declines, recording who did what", async () => {
    const { client, job, freelancer, jobId } = await proposalSetup();
    const { proposalId } = await submitProposal(freelancer.actor, proposalValues(job._id));

    expect(await shortlistProposal(client.actor, proposalId)).toEqual({ proposalId, jobId, status: "SHORTLISTED" });
    const shortlisted = await notificationsOf(freelancer.user._id, "PROPOSAL_SHORTLISTED");
    expect(shortlisted).toHaveLength(1);
    expect(shortlisted[0]?.link).toBe(`/dashboard/applications/${proposalId}`);
    const twice = await catchError(shortlistProposal(client.actor, proposalId));
    expect(twice).toBeInstanceOf(ConflictError);
    expect((twice as ConflictError).message).toBe("This proposal is already on your shortlist.");

    expect((await unshortlistProposal(client.actor, proposalId)).status).toBe("SUBMITTED");
    expect(await notificationsOf(freelancer.user._id)).toHaveLength(1);

    const message = "We chose someone with more booking experience.";
    expect((await rejectProposal(client.actor, { proposalId, message })).status).toBe("REJECTED");
    const rejections = await notificationsOf(freelancer.user._id, "PROPOSAL_REJECTED");
    expect(rejections).toHaveLength(1);
    expect(rejections[0]?.body).toContain(`Message from the client: ${message}`);
    expect(await catchError(rejectProposal(client.actor, { proposalId, message: null }))).toBeInstanceOf(ConflictError);
    expect(await catchError(unshortlistProposal(client.actor, proposalId))).toBeInstanceOf(ConflictError);

    const stored = await proposalById(proposalId);
    expect(stored.statusHistory.map((entry) => [entry.status, entry.by.toHexString()])).toEqual([
      ["SUBMITTED", freelancer.id],
      ["SHORTLISTED", client.id],
      ["SUBMITTED", client.id],
      ["REJECTED", client.id],
    ]);
  });

  it("does not use the freelancer's monthly allowance when the client takes a proposal off the shortlist", async () => {
    const { client, job, freelancer } = await proposalSetup();
    const { proposalId } = await submitProposal(freelancer.actor, proposalValues(job._id));
    expect(await countProposalsThisMonth(freelancer.id)).toBe(1);

    await shortlistProposal(client.actor, proposalId);
    await unshortlistProposal(client.actor, proposalId);
    await shortlistProposal(client.actor, proposalId);
    await unshortlistProposal(client.actor, proposalId);

    expect((await proposalById(proposalId)).statusHistory.filter((entry) => entry.status === "SUBMITTED")).toHaveLength(3);
    expect(await countProposalsThisMonth(freelancer.id)).toBe(1);
  });

  it("lets only the job's client review its proposals", async () => {
    const { job, freelancer } = await proposalSetup();
    const { proposalId } = await submitProposal(freelancer.actor, proposalValues(job._id));
    const stranger = await clientMember();

    const attempts = [
      () => shortlistProposal(stranger.actor, proposalId),
      () => unshortlistProposal(stranger.actor, proposalId),
      () => rejectProposal(stranger.actor, { proposalId, message: null }),
      () => setClientNote(stranger.actor, { proposalId, note: "Looks good." }),
      () => shortlistProposal(stranger.actor, "not-a-proposal-id"),
    ];
    for (const attempt of attempts) expect(await catchError(attempt)).toBeInstanceOf(NotFoundError);
    expect(await catchError(shortlistProposal(freelancer.actor, proposalId))).toBeInstanceOf(ForbiddenError);
    expect(await proposalById(proposalId)).toMatchObject({ status: "SUBMITTED", clientNote: null });
  });

  it("lets exactly one of two simultaneous decisions win", async () => {
    const { client, job, freelancer } = await proposalSetup();
    const { proposalId } = await submitProposal(freelancer.actor, proposalValues(job._id));

    const outcomes = await Promise.allSettled([
      shortlistProposal(client.actor, proposalId),
      rejectProposal(client.actor, { proposalId, message: null }),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    const failures = outcomes.flatMap((outcome) => (outcome.status === "rejected" ? [outcome.reason] : []));
    expect(failures).toHaveLength(1);
    expect(failures[0]).toBeInstanceOf(ConflictError);

    const stored = await proposalById(proposalId);
    expect(["SHORTLISTED", "REJECTED"]).toContain(stored.status);
    expect(stored.statusHistory).toHaveLength(2);
    expect(await NotificationModel.countDocuments({ user: freelancer.user._id })).toBe(1);
  });

  it("keeps the client's private note away from the freelancer", async () => {
    const { client, job, freelancer } = await proposalSetup();
    const { proposalId } = await submitProposal(freelancer.actor, proposalValues(job._id));
    const note = "Strong portfolio; ask about availability in March.";

    await setClientNote(client.actor, { proposalId, note });
    expect((await proposalById(proposalId)).clientNote).toBe(note);
    const own = await getFreelancerProposal(freelancer.actor, proposalId);
    expect(own?.id).toBe(proposalId);
    expect(JSON.stringify(own)).not.toContain("availability in March");

    await setClientNote(client.actor, { proposalId, note: null });
    expect((await proposalById(proposalId)).clientNote).toBeNull();
  });
});

describe("hiring hand-off (§22)", () => {
  it("gives the hire form the proposal, job and freelancer, then accepts and reverts", async () => {
    const { client, job, freelancer, jobId } = await proposalSetup();
    const { proposalId } = await submitProposal(freelancer.actor, proposalValues(job._id));
    await shortlistProposal(client.actor, proposalId);
    const contractId = new Types.ObjectId().toHexString();

    expect(await getProposalForHire(client.actor, proposalId)).toEqual({
      proposal: {
        id: proposalId,
        status: "SHORTLISTED",
        coverLetter: COVER_LETTER,
        bidAmount: 3_500_000,
        bidType: "FIXED",
        deliveryDays: 21,
      },
      job: {
        id: jobId,
        slug: job.slug,
        title: job.title,
        budgetType: "FIXED",
        budgetMin: 2_000_000,
        budgetMax: 5_000_000,
        status: "OPEN",
      },
      freelancer: {
        id: freelancer.id,
        fullName: freelancer.user.fullName,
        username: freelancer.user.username,
        avatarUrl: null,
        headline: "Full-stack developer building fast, accessible web apps",
      },
      isDemo: false,
    });

    await withTransaction((session) => acceptProposalForContract(client.actor, proposalId, contractId, session));
    const accepted = await proposalById(proposalId);
    expect(accepted.status).toBe("ACCEPTED");
    expect(accepted.contract?.toHexString()).toBe(contractId);
    const twice = await catchError(acceptProposalForContract(client.actor, proposalId, contractId, null));
    expect(twice).toBeInstanceOf(ConflictError);

    await revertAcceptedProposal(proposalId, null);
    const reverted = await proposalById(proposalId);
    expect(reverted).toMatchObject({ status: "SHORTLISTED", contract: null });
    expect(reverted.statusHistory.map((entry) => [entry.status, entry.by.toHexString()])).toEqual([
      ["SUBMITTED", freelancer.id],
      ["SHORTLISTED", client.id],
      ["ACCEPTED", client.id],
      ["SHORTLISTED", client.id],
    ]);

    // Retries are harmless.
    await revertAcceptedProposal(proposalId, null);
    expect((await proposalById(proposalId)).statusHistory).toHaveLength(4);
    expect(await catchError(revertAcceptedProposal(new Types.ObjectId().toHexString(), null))).toBeInstanceOf(NotFoundError);
  });

  it("joins the contract's transaction", async () => {
    const { client, job, freelancer } = await proposalSetup();
    const { proposalId } = await submitProposal(freelancer.actor, proposalValues(job._id));

    const rolledBack = await catchError(
      withTransaction(async (session) => {
        await acceptProposalForContract(client.actor, proposalId, new Types.ObjectId().toHexString(), session);
        throw new Error("The contract could not be saved.");
      }),
    );
    expect(rolledBack).toBeInstanceOf(Error);
    expect(await proposalById(proposalId)).toMatchObject({ status: "SUBMITTED", contract: null });
  });

  it("lets only the job's client hire, and only for proposals still under review", async () => {
    const { client, job, freelancer } = await proposalSetup();
    const { proposalId } = await submitProposal(freelancer.actor, proposalValues(job._id));
    const contractId = new Types.ObjectId().toHexString();
    const stranger = await clientMember();

    expect(await catchError(acceptProposalForContract(stranger.actor, proposalId, contractId, null))).toBeInstanceOf(NotFoundError);
    expect(await catchError(getProposalForHire(stranger.actor, proposalId))).toBeInstanceOf(NotFoundError);
    expect(await catchError(getProposalForHire(freelancer.actor, proposalId))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(acceptProposalForContract(client.actor, proposalId, "not-a-contract-id", null))).toBeInstanceOf(
      ValidationError,
    );

    await rejectProposal(client.actor, { proposalId, message: null });
    expect(await catchError(acceptProposalForContract(client.actor, proposalId, contractId, null))).toBeInstanceOf(ConflictError);
    expect(await proposalById(proposalId)).toMatchObject({ status: "REJECTED", contract: null });
  });
});
