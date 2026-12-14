import { describe, expect, it, vi } from "vitest";
import { submitMilestoneSchema } from "@/lib/validation/milestones";
import { ConflictError, DemoRestrictedError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { ContractModel } from "@/server/models/contract";
import { DisputeModel } from "@/server/models/dispute";
import { FileModel } from "@/server/models/file";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { MilestoneModel } from "@/server/models/milestone";
import { getContractWorkspace } from "@/server/services/contracts/read";
import { completeContract, resolveDispute as resolveFromContracts } from "@/server/services/contracts/service";
import {
  addDisputeEvidence,
  addDisputeNote,
  openDispute,
  resolveDispute,
  setDisputeUnderReview,
} from "@/server/services/disputes/service";
import { approveMilestone, recordOffPlatformPayment, startMilestone, submitMilestone } from "@/server/services/milestones/service";
import { createReview } from "@/server/services/reviews/service";
import { actorFromUser, createAdminUser, createUser } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { activeSetup, auditEntries, notificationsOf, uploadedFile, type OfferSetup } from "../contracts/helpers";

vi.mock("@/server/services/messaging/service", () => ({
  ensureConversation: vi.fn(async () => ({ conversationId: "64b7f0c2a1b2c3d4e5f60799" })),
  postSystemMessage: vi.fn(async () => undefined),
}));

setupTestDatabase();

const DESCRIPTION = "The second milestone is two weeks late and there has been no update since.";

async function adminActor() {
  return actorFromUser(await createAdminUser());
}

async function disputed(setup: OfferSetup, evidence: string[] = []) {
  return openDispute(setup.client.actor, {
    contractId: setup.contractId,
    milestoneId: setup.milestoneIds[0] ?? null,
    reason: "MISSED_DEADLINE",
    description: DESCRIPTION,
    evidence,
  });
}

describe("opening a dispute", () => {
  it("moves the contract into dispute, attaches evidence and tells the other party", async () => {
    const setup = await activeSetup();
    const file = await uploadedFile(setup.client.user._id, "DISPUTE_EVIDENCE", "timeline.pdf");
    const { disputeId } = await disputed(setup, [file._id.toHexString()]);

    const dispute = await DisputeModel.findById(disputeId).orFail().lean();
    expect(dispute).toMatchObject({ status: "OPEN", reason: "MISSED_DEADLINE", description: DESCRIPTION });
    expect(dispute.raisedBy.equals(setup.client.user._id)).toBe(true);
    expect(dispute.against.equals(setup.freelancer.user._id)).toBe(true);
    expect(dispute.evidence.map((item) => item.name)).toEqual(["timeline.pdf"]);
    expect((await FileModel.findById(file._id).orFail().lean()).contexts).toEqual([
      expect.objectContaining({ type: "DISPUTE" }),
    ]);
    expect((await ContractModel.findById(setup.contractId).orFail().lean()).status).toBe("DISPUTED");
    expect(await notificationsOf(setup.freelancer.user._id, "DISPUTE_OPENED")).toHaveLength(1);
    expect(await auditEntries("dispute.opened")).toHaveLength(1);

    const view = await getContractWorkspace(setup.freelancer.actor, setup.contractId);
    expect(view.dispute).toMatchObject({ id: disputeId, status: "OPEN", raisedByViewer: false, milestone: { id: setup.milestoneIds[0] } });
    expect(view.can).toMatchObject({ cancel: false, openDispute: false, complete: false, addMilestone: false });
  });

  it("allows one open dispute per contract", async () => {
    const setup = await activeSetup();
    const results = await Promise.allSettled([
      disputed(setup),
      openDispute(setup.freelancer.actor, {
        contractId: setup.contractId,
        milestoneId: null,
        reason: "NON_PAYMENT",
        description: "The approved milestone has not been paid after three weeks.",
        evidence: [],
      }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect(rejected?.status === "rejected" ? rejected.reason : null).toBeInstanceOf(ConflictError);
    expect(await DisputeModel.countDocuments()).toBe(1);
  });

  it("freezes milestone work and payment records", async () => {
    const setup = await activeSetup();
    const [first] = setup.milestoneIds;
    if (!first) throw new Error("expected a milestone");
    await startMilestone(setup.freelancer.actor, first);
    await submitMilestone(setup.freelancer.actor, submitMilestoneSchema.parse({ milestoneId: first, note: "Done.", links: [], fileIds: [] }));
    await disputed(setup);
    expect(await catchError(approveMilestone(setup.client.actor, { milestoneId: first, feedback: null }))).toBeInstanceOf(ConflictError);
    expect(await catchError(recordOffPlatformPayment(setup.client.actor, { milestoneId: first, reference: null }))).toBeInstanceOf(
      ConflictError,
    );
    expect(await catchError(completeContract(setup.client.actor, setup.contractId))).toBeInstanceOf(ConflictError);
    expect((await MilestoneModel.findById(first).orFail().lean()).status).toBe("SUBMITTED");
  });

  it("checks the milestone and the evidence belong to the contract and the member", async () => {
    const setup = await activeSetup();
    const other = await activeSetup();
    const wrongMilestone = await catchError(
      openDispute(setup.client.actor, {
        contractId: setup.contractId,
        milestoneId: other.milestoneIds[0] ?? null,
        reason: "QUALITY",
        description: DESCRIPTION,
        evidence: [],
      }),
    );
    expect(wrongMilestone).toBeInstanceOf(ValidationError);
    const notMine = await uploadedFile(setup.freelancer.user._id, "DISPUTE_EVIDENCE");
    expect(await catchError(disputed(setup, [notMine._id.toHexString()]))).toBeInstanceOf(ValidationError);
    expect((await ContractModel.findById(setup.contractId).orFail().lean()).status).toBe("ACTIVE");
  });

  it("is only for active contracts in the member's realm", async () => {
    const demo = await activeSetup({ isDemo: true });
    const realClient = { ...demo.client.actor, isDemo: false };
    expect(
      await catchError(
        openDispute(realClient, { contractId: demo.contractId, milestoneId: null, reason: "QUALITY", description: DESCRIPTION, evidence: [] }),
      ),
    ).toBeInstanceOf(DemoRestrictedError);
    // Demo accounts can use disputes on demo contracts.
    const { disputeId } = await disputed(demo);
    expect((await DisputeModel.findById(disputeId).orFail().lean()).isDemo).toBe(true);
  });
});

describe("evidence", () => {
  it("either party can add files while the dispute is open, up to the limit", async () => {
    const setup = await activeSetup();
    const { disputeId } = await disputed(setup);
    const file = await uploadedFile(setup.freelancer.user._id, "DISPUTE_EVIDENCE", "chat-log.pdf");
    await addDisputeEvidence(setup.freelancer.actor, { disputeId, evidence: [file._id.toHexString()] });
    expect((await DisputeModel.findById(disputeId).orFail().lean()).evidence.map((item) => item.name)).toEqual(["chat-log.pdf"]);
    expect(await notificationsOf(setup.client.user._id, "DISPUTE_UPDATED")).toHaveLength(1);

    const many = await Promise.all(
      Array.from({ length: 10 }, (_, index) => uploadedFile(setup.client.user._id, "DISPUTE_EVIDENCE", `proof-${index}.pdf`)),
    );
    const tooMany = await catchError(
      addDisputeEvidence(setup.client.actor, { disputeId, evidence: many.map((item) => item._id.toHexString()) }),
    );
    expect(tooMany).toBeInstanceOf(ValidationError);
    expect((await DisputeModel.findById(disputeId).orFail().lean()).evidence).toHaveLength(1);

    const admin = await adminActor();
    await resolveDispute(admin, disputeId, { outcome: "RESUME_CONTRACT", note: "Both sides agreed on a new date." });
    const late = await uploadedFile(setup.client.user._id, "DISPUTE_EVIDENCE");
    expect(await catchError(addDisputeEvidence(setup.client.actor, { disputeId, evidence: [late._id.toHexString()] }))).toBeInstanceOf(
      ConflictError,
    );
  });

  it("strangers can't see or add to a dispute", async () => {
    const setup = await activeSetup();
    const { disputeId } = await disputed(setup);
    const strangerUser = await createUser({ role: "CLIENT" });
    const file = await uploadedFile(strangerUser._id, "DISPUTE_EVIDENCE");
    const error = await catchError(addDisputeEvidence(actorFromUser(strangerUser), { disputeId, evidence: [file._id.toHexString()] }));
    expect(error).toBeInstanceOf(NotFoundError);
    expect((await DisputeModel.findById(disputeId).orFail().lean()).evidence).toHaveLength(0);
  });
});

describe("the FORGE team's actions", () => {
  it("are for admins only", async () => {
    const setup = await activeSetup();
    const { disputeId } = await disputed(setup);
    for (const actor of [setup.client.actor, setup.freelancer.actor]) {
      expect(await catchError(setDisputeUnderReview(actor, disputeId))).toBeInstanceOf(ForbiddenError);
      expect(await catchError(addDisputeNote(actor, disputeId, "Internal note."))).toBeInstanceOf(ForbiddenError);
      expect(await catchError(resolveDispute(actor, disputeId, { outcome: "CANCEL_CONTRACT", note: "Cancelling it myself." }))).toBeInstanceOf(
        ForbiddenError,
      );
    }
    expect((await DisputeModel.findById(disputeId).orFail().lean()).status).toBe("OPEN");
  });

  it("move it under review, keep notes and are audited", async () => {
    const setup = await activeSetup();
    const { disputeId } = await disputed(setup);
    const admin = await adminActor();
    await setDisputeUnderReview(admin, disputeId);
    expect(await catchError(setDisputeUnderReview(admin, disputeId))).toBeInstanceOf(ConflictError);
    await addDisputeNote(admin, disputeId, "Asked both parties for the delivery timeline.");
    const dispute = await DisputeModel.findById(disputeId).orFail().lean();
    expect(dispute.status).toBe("UNDER_REVIEW");
    expect(dispute.notes.map((note) => note.body)).toEqual(["Asked both parties for the delivery timeline."]);
    expect(await auditEntries("dispute.under_review")).toHaveLength(1);
    expect(await auditEntries("dispute.note_added")).toHaveLength(1);
    expect(await notificationsOf(setup.client.user._id, "DISPUTE_UPDATED")).toHaveLength(1);
    expect(await notificationsOf(setup.freelancer.user._id, "DISPUTE_UPDATED")).toHaveLength(1);
    // Internal notes never reach the parties' view.
    expect(JSON.stringify(await getContractWorkspace(setup.client.actor, setup.contractId))).not.toContain("delivery timeline");
  });

  it("resume the contract", async () => {
    const setup = await activeSetup();
    const { disputeId } = await disputed(setup);
    const admin = await adminActor();
    await resolveFromContracts(admin, disputeId, { outcome: "RESUME_CONTRACT", note: "The freelancer shared a new delivery date." });
    const dispute = await DisputeModel.findById(disputeId).orFail().lean();
    expect(dispute.status).toBe("RESOLVED");
    expect(dispute.resolution).toMatchObject({ outcome: "RESUME_CONTRACT", note: "The freelancer shared a new delivery date." });
    expect((await ContractModel.findById(setup.contractId).orFail().lean()).status).toBe("ACTIVE");
    expect(await notificationsOf(setup.client.user._id, "DISPUTE_RESOLVED")).toHaveLength(1);
    expect(await notificationsOf(setup.freelancer.user._id, "DISPUTE_RESOLVED")).toHaveLength(1);
    expect(await auditEntries("dispute.resolved")).toHaveLength(1);
    expect(await catchError(resolveDispute(admin, disputeId, { outcome: "CANCEL_CONTRACT", note: "Second decision." }))).toBeInstanceOf(
      ConflictError,
    );
  });

  it("complete the contract and open reviews", async () => {
    const setup = await activeSetup();
    const { disputeId } = await disputed(setup);
    await resolveDispute(await adminActor(), disputeId, { outcome: "COMPLETE_CONTRACT", note: "The work was delivered as agreed." });
    const contract = await ContractModel.findById(setup.contractId).orFail().lean();
    expect(contract.status).toBe("COMPLETED");
    expect(contract.reviewsEnabledAt).toBeInstanceOf(Date);
    expect(await MilestoneModel.countDocuments({ contract: setup.contractId, status: "CANCELLED" })).toBe(2);
    expect((await FreelancerProfileModel.findOne({ user: setup.freelancer.user._id }).orFail().lean()).jobsCompleted).toBe(1);
    await createReview(setup.freelancer.actor, { contractId: setup.contractId, rating: 3, comment: "It got sorted out." });
    const view = await getContractWorkspace(setup.client.actor, setup.contractId);
    expect(view.events.at(-1)).toMatchObject({ status: "COMPLETED", byName: "FORGE team" });
  });

  it("cancel the contract", async () => {
    const setup = await activeSetup();
    const { disputeId } = await disputed(setup);
    const admin = await adminActor();
    await resolveDispute(admin, disputeId, { outcome: "CANCEL_CONTRACT", note: "The freelancer could not deliver the agreed work." });
    const contract = await ContractModel.findById(setup.contractId).orFail().lean();
    expect(contract.status).toBe("CANCELLED");
    expect(contract.cancellation?.reason).toBe("The freelancer could not deliver the agreed work.");
    expect(contract.cancellation?.by.toHexString()).toBe(admin.id);
  });

  it("can't act on demo disputes from a real account", async () => {
    const setup = await activeSetup({ isDemo: true });
    const { disputeId } = await disputed(setup);
    expect(await catchError(setDisputeUnderReview(await adminActor(), disputeId))).toBeInstanceOf(DemoRestrictedError);
  });
});
