import { describe, expect, it } from "vitest";
import { toObjectId } from "@/server/db/dto";
import { DemoRestrictedError, EmailNotVerifiedError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { ConversationModel } from "@/server/models/conversation";
import { MessageModel } from "@/server/models/message";
import { NotificationModel } from "@/server/models/notification";
import { UserModel } from "@/server/models/user";
import { ensureConversation, postSystemMessage, startConversation } from "@/server/services/messaging/service";
import {
  actorFromUser,
  createAdminUser,
  createClientUser,
  createContract,
  createConversation,
  createFreelancerProfile,
  createFreelancerUser,
  createJob,
  createJobInvitation,
  createProposal,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

/**
 * ensureConversation, postSystemMessage and startConversation
 * (docs/ARCHITECTURE.md §22): idempotent and race-safe creation, system
 * messages, and who may start which conversation.
 */

setupTestDatabase();

describe("ensureConversation", () => {
  it("creates the conversation once and returns it on every later call, in either participant order", async () => {
    const client = await createClientUser();
    const freelancer = await createFreelancerUser();
    const job = await createJob({ client: client._id });
    const input = {
      participantIds: [client._id.toHexString(), freelancer._id.toHexString()] as [string, string],
      context: { type: "INVITATION" as const, jobId: job._id.toHexString() },
      isDemo: false,
    };

    const first = await ensureConversation(input);
    const again = await ensureConversation({ ...input, participantIds: [input.participantIds[1], input.participantIds[0]] });
    expect(again.conversationId).toBe(first.conversationId);
    expect(await ConversationModel.countDocuments()).toBe(1);

    const stored = await ConversationModel.findById(first.conversationId).lean();
    const sortedIds = [client._id.toHexString(), freelancer._id.toHexString()].sort();
    expect(stored?.participantKey).toBe(`${sortedIds.join(":")}:INVITATION:${job._id.toHexString()}`);
    expect(stored?.context).toMatchObject({ type: "INVITATION", proposal: null, contract: null });
    expect(stored?.context.job?.toHexString()).toBe(job._id.toHexString());
    expect(stored?.reads).toHaveLength(2);
    expect(stored?.unread.map((entry) => entry.count)).toEqual([0, 0]);
    expect(stored?.lastMessage).toBeNull();
    expect(stored?.isDemo).toBe(false);
  });

  it("returns one conversation when many requests race to create it", async () => {
    const client = await createClientUser();
    const freelancer = await createFreelancerUser();
    const ids: [string, string] = [client._id.toHexString(), freelancer._id.toHexString()];
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        ensureConversation({ participantIds: index % 2 ? ids : [ids[1], ids[0]], context: { type: "DIRECT" }, isDemo: false }),
      ),
    );
    expect(new Set(results.map((result) => result.conversationId)).size).toBe(1);
    expect(await ConversationModel.countDocuments()).toBe(1);
  });

  it("keeps separate conversations per context", async () => {
    const proposal = await createProposal();
    const ids: [string, string] = [proposal.client.toHexString(), proposal.freelancer.toHexString()];
    const direct = await ensureConversation({ participantIds: ids, context: { type: "DIRECT" }, isDemo: false });
    const about = await ensureConversation({
      participantIds: ids,
      context: { type: "PROPOSAL", jobId: proposal.job.toHexString(), proposalId: proposal._id.toHexString() },
      isDemo: false,
    });
    expect(about.conversationId).not.toBe(direct.conversationId);
    expect(await ConversationModel.countDocuments()).toBe(2);
  });

  it("refuses one participant, invalid ids and a context without its record", async () => {
    const user = await createClientUser();
    const id = user._id.toHexString();
    expect(await catchError(ensureConversation({ participantIds: [id, id], context: { type: "DIRECT" }, isDemo: false }))).toBeInstanceOf(
      ValidationError,
    );
    expect(
      await catchError(ensureConversation({ participantIds: [id, "nope"], context: { type: "DIRECT" }, isDemo: false })),
    ).toBeInstanceOf(ValidationError);
    const other = (await createFreelancerUser())._id.toHexString();
    for (const context of [{ type: "PROPOSAL" as const }, { type: "CONTRACT" as const }, { type: "INVITATION" as const }]) {
      expect(await catchError(ensureConversation({ participantIds: [id, other], context, isDemo: false })), context.type).toBeInstanceOf(
        ValidationError,
      );
    }
    expect(await ConversationModel.countDocuments()).toBe(0);
  });
});

describe("postSystemMessage", () => {
  it("adds a SYSTEM message without a sender that moves the conversation up but is not unread and notifies nobody", async () => {
    const conversation = await createConversation();
    const before = conversation.lastMessageAt;
    await postSystemMessage(conversation._id.toHexString(), "  Meera invited you to apply to \"Build a booking dashboard\".  ");

    const [message] = await MessageModel.find({ conversation: conversation._id }).lean();
    expect(message).toMatchObject({ kind: "SYSTEM", sender: null, body: 'Meera invited you to apply to "Build a booking dashboard".' });
    const stored = await ConversationModel.findById(conversation._id).lean();
    expect(stored?.lastMessage).toMatchObject({ sender: null, body: 'Meera invited you to apply to "Build a booking dashboard".' });
    expect(stored?.lastMessageAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(stored?.unread.every((entry) => entry.count === 0)).toBe(true);
    expect(await NotificationModel.countDocuments()).toBe(0);
  });

  it("clips long text, keeps the conversation's realm and refuses empty text or unknown conversations", async () => {
    const conversation = await createConversation({ isDemo: true });
    await postSystemMessage(conversation._id.toHexString(), "x".repeat(6000));
    const message = await MessageModel.findOne({ conversation: conversation._id }).lean();
    expect(message?.body).toHaveLength(5000);
    expect(message?.isDemo).toBe(true);
    expect((await ConversationModel.findById(conversation._id).lean())?.lastMessage?.body).toHaveLength(140);

    expect(await catchError(postSystemMessage(conversation._id.toHexString(), "   "))).toBeInstanceOf(ValidationError);
    expect(await catchError(postSystemMessage("65f0c0ffee0000000000abcd", "Hello"))).toBeInstanceOf(NotFoundError);
    expect(await catchError(postSystemMessage("nope", "Hello"))).toBeInstanceOf(NotFoundError);
  });
});

describe("startConversation", () => {
  it("opens a direct conversation with a freelancer who has a public profile, once", async () => {
    const client = await createClientUser();
    const profile = await createFreelancerProfile();
    const input = { userId: profile.user.toHexString(), context: { type: "DIRECT" as const } };

    const first = await startConversation(actorFromUser(client), input);
    const again = await startConversation(actorFromUser(client), input);
    expect(again.conversationId).toBe(first.conversationId);
    // The freelancer opening it from their side finds the same conversation.
    const freelancer = await UserModel.findById(profile.user).orFail();
    expect((await startConversation(actorFromUser(freelancer), { userId: client._id.toHexString(), context: { type: "DIRECT" } })).conversationId).toBe(
      first.conversationId,
    );
    expect(await ConversationModel.countDocuments()).toBe(1);
  });

  it("refuses a direct conversation with someone the actor shares nothing with and who has no public profile", async () => {
    const freelancer = await createFreelancerUser();
    const client = await createClientUser();
    const privateProfile = await createFreelancerProfile({ visibility: "PRIVATE" });

    expect(
      await catchError(startConversation(actorFromUser(freelancer), { userId: client._id.toHexString(), context: { type: "DIRECT" } })),
    ).toBeInstanceOf(ForbiddenError);
    expect(
      await catchError(
        startConversation(actorFromUser(client), { userId: privateProfile.user.toHexString(), context: { type: "DIRECT" } }),
      ),
    ).toBeInstanceOf(ForbiddenError);
    expect(await ConversationModel.countDocuments()).toBe(0);

    // A proposal between them is enough.
    await createProposal({ freelancer: freelancer._id, job: (await createJob({ client: client._id }))._id });
    await expect(
      startConversation(actorFromUser(freelancer), { userId: client._id.toHexString(), context: { type: "DIRECT" } }),
    ).resolves.toMatchObject({ conversationId: expect.any(String) });
  });

  it("starts proposal, contract and invitation conversations only between their parties, with ids taken from the records", async () => {
    const contract = await createContract();
    const client = await UserModel.findById(contract.client).orFail();
    const freelancerId = contract.freelancer.toHexString();

    const aboutProposal = await startConversation(actorFromUser(client), {
      userId: freelancerId,
      context: { type: "PROPOSAL", proposalId: contract.proposal.toHexString() },
    });
    const stored = await ConversationModel.findById(aboutProposal.conversationId).lean();
    expect(stored?.context.job?.toHexString()).toBe(contract.job.toHexString());
    expect(stored?.context.proposal?.toHexString()).toBe(contract.proposal.toHexString());

    const aboutContract = await startConversation(actorFromUser(client), {
      userId: freelancerId,
      context: { type: "CONTRACT", contractId: contract._id.toHexString() },
    });
    expect((await ConversationModel.findById(aboutContract.conversationId).lean())?.context.contract?.toHexString()).toBe(
      contract._id.toHexString(),
    );

    // Someone else's proposal, contract or invitation is not found.
    const stranger = await createFreelancerUser();
    const elsewhere = await createJobInvitation();
    for (const context of [
      { type: "PROPOSAL" as const, proposalId: contract.proposal.toHexString() },
      { type: "CONTRACT" as const, contractId: contract._id.toHexString() },
      { type: "INVITATION" as const, jobId: elsewhere.job.toHexString() },
    ]) {
      expect(await catchError(startConversation(actorFromUser(client), { userId: stranger._id.toHexString(), context })), context.type).toBeInstanceOf(
        NotFoundError,
      );
    }

    const invitation = await createJobInvitation({ job: contract.job, freelancer: stranger._id });
    await expect(
      startConversation(actorFromUser(stranger), { userId: client._id.toHexString(), context: { type: "INVITATION", jobId: invitation.job.toHexString() } }),
    ).resolves.toMatchObject({ conversationId: expect.any(String) });
  });

  it("keeps real and demo accounts apart", async () => {
    const client = await createClientUser();
    const sample = await createFreelancerProfile({ isDemo: true });
    expect(
      await catchError(startConversation(actorFromUser(client), { userId: sample.user.toHexString(), context: { type: "DIRECT" } })),
    ).toBeInstanceOf(DemoRestrictedError);

    const demoClient = await createClientUser({ isDemo: true });
    const real = await createFreelancerProfile();
    expect(
      await catchError(startConversation(actorFromUser(demoClient), { userId: real.user.toHexString(), context: { type: "DIRECT" } })),
    ).toBeInstanceOf(DemoRestrictedError);

    const conversation = await startConversation(actorFromUser(demoClient), { userId: sample.user.toHexString(), context: { type: "DIRECT" } });
    expect((await ConversationModel.findById(conversation.conversationId).lean())?.isDemo).toBe(true);
    expect(await ConversationModel.countDocuments()).toBe(1);
  });

  it("refuses admins, unverified accounts, oneself, missing and inactive members", async () => {
    const profile = await createFreelancerProfile();
    const target = profile.user.toHexString();
    const direct = { type: "DIRECT" as const };

    const admin = await createAdminUser();
    expect(await catchError(startConversation(actorFromUser(admin), { userId: target, context: direct }))).toBeInstanceOf(ForbiddenError);

    const unverified = await createClientUser({ emailVerified: false });
    expect(await catchError(startConversation(actorFromUser(unverified), { userId: target, context: direct }))).toBeInstanceOf(
      EmailNotVerifiedError,
    );

    const client = await createClientUser();
    expect(await catchError(startConversation(actorFromUser(client), { userId: client._id.toHexString(), context: direct }))).toBeInstanceOf(
      ValidationError,
    );
    expect(await catchError(startConversation(actorFromUser(client), { userId: "65f0c0ffee0000000000abcd", context: direct }))).toBeInstanceOf(
      NotFoundError,
    );
    expect(await catchError(startConversation(actorFromUser(client), { userId: admin._id.toHexString(), context: direct }))).toBeInstanceOf(
      NotFoundError,
    );

    const suspended = await createFreelancerProfile({ user: (await createFreelancerUser({ status: "SUSPENDED" }))._id });
    expect(
      await catchError(startConversation(actorFromUser(client), { userId: suspended.user.toHexString(), context: direct })),
    ).toBeInstanceOf(ForbiddenError);
    expect(await ConversationModel.countDocuments({ participants: toObjectId(client._id.toHexString()) })).toBe(0);
  });
});
