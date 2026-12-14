import { describe, expect, it } from "vitest";
import { markConversationReadAction, sendMessageAction, startConversationAction } from "@/server/actions/messages";
import { startSupportViewAction } from "@/server/actions/support-view";
import { ConversationModel } from "@/server/models/conversation";
import { MessageModel } from "@/server/models/message";
import { ensureConversation, sendMessage } from "@/server/services/messaging/service";
import { actorFromUser, createClientUser, createFreelancerProfile, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { getRevalidatedPaths } from "../../helpers/next";
import { createPasswordUser, requestFrom, signIn, type PasswordUser } from "../auth/helpers";

/**
 * Messaging actions (docs/ARCHITECTURE.md §14, §18, §22): what they return,
 * the Payment Shield on each of them, support view and account checks.
 */

setupTestDatabase();

const WITHOUT_ACCESS = ["none", "pending", "failed", "expired"] as const satisfies readonly MembershipFixture[];

async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}): Promise<PasswordUser> {
  const user = await createPasswordUser({ role: "CLIENT", ...options });
  await signIn(user.email);
  requestFrom("198.51.100.60");
  return user;
}

/** A conversation between `memberId` and a new client who has sent one message. */
async function conversationFor(memberId: string): Promise<{ conversationId: string; senderId: string }> {
  const sender = await createClientUser({ fullName: "Asha Rao" });
  const { conversationId } = await ensureConversation({
    participantIds: [sender._id.toHexString(), memberId],
    context: { type: "DIRECT" },
    isDemo: false,
  });
  await sendMessage(actorFromUser(sender), { conversationId, body: "Hello from Asha", attachmentIds: [] });
  return { conversationId, senderId: sender._id.toHexString() };
}

async function unreadOf(conversationId: string, userId: string): Promise<number | undefined> {
  const stored = await ConversationModel.findById(conversationId).lean();
  return stored?.unread.find((entry) => entry.user.toHexString() === userId)?.count;
}

describe("startConversationAction", () => {
  it("opens the conversation and returns the messages link of the actor's area", async () => {
    await signedIn({ role: "CLIENT" });
    const profile = await createFreelancerProfile();
    const result = await startConversationAction({ userId: profile.user.toHexString(), context: { type: "DIRECT" } });
    expect(result).toEqual({
      ok: true,
      data: { conversationId: expect.any(String), href: expect.stringMatching(/^\/client\/messages\?c=[a-f0-9]{24}$/) },
    });
    expect(getRevalidatedPaths()).toContain("/client/messages");

    await signedIn({ role: "FREELANCER" });
    const other = await createFreelancerProfile();
    expect(await startConversationAction({ userId: other.user.toHexString(), context: { type: "DIRECT" } })).toMatchObject({
      ok: true,
      data: { href: expect.stringMatching(/^\/dashboard\/messages\?c=/) },
    });
  });

  it("validates the input and needs a verified email", async () => {
    await signedIn();
    expect(await startConversationAction({ userId: "someone", context: { type: "DIRECT" } })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
    const profile = await createFreelancerProfile();
    await signedIn({ emailVerified: false });
    expect(await startConversationAction({ userId: profile.user.toHexString(), context: { type: "DIRECT" } })).toMatchObject({
      ok: false,
      error: { code: "EMAIL_NOT_VERIFIED" },
    });
    expect(await ConversationModel.countDocuments()).toBe(0);
  });
});

describe("sendMessageAction and markConversationReadAction", () => {
  it("send a message and mark the conversation read", async () => {
    const member = await signedIn({ role: "FREELANCER" });
    const { conversationId, senderId } = await conversationFor(member.userId);
    expect(await unreadOf(conversationId, member.userId)).toBe(1);

    const read = await markConversationReadAction({ conversationId });
    expect(read).toMatchObject({ ok: true, data: { changed: true } });
    expect(await unreadOf(conversationId, member.userId)).toBe(0);

    const sent = await sendMessageAction({ conversationId, body: "Thanks, I'll reply by tonight." });
    expect(sent).toMatchObject({ ok: true, data: { senderId: member.userId, body: "Thanks, I'll reply by tonight.", kind: "USER" } });
    expect(await unreadOf(conversationId, senderId)).toBe(1);
    expect(getRevalidatedPaths()).toEqual([]);
  });

  it("report empty messages as field errors", async () => {
    const member = await signedIn();
    const { conversationId } = await conversationFor(member.userId);
    expect(await sendMessageAction({ conversationId, body: "   " })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { body: ["Write a message or attach a file."] } },
    });
  });

  it("refuse staff accounts", async () => {
    await signedIn({ role: "ADMIN" });
    const someone = await createClientUser();
    const { conversationId } = await conversationFor(someone._id.toHexString());
    expect(await sendMessageAction({ conversationId, body: "Hi" })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await markConversationReadAction({ conversationId })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await startConversationAction({ userId: someone._id.toHexString(), context: { type: "DIRECT" } })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
  });
});

describe.each(WITHOUT_ACCESS)("Payment Shield: membership %s", (membership) => {
  it("refuses to start a conversation and creates nothing", async () => {
    await signedIn({ membership });
    const profile = await createFreelancerProfile();
    const result = await startConversationAction({ userId: profile.user.toHexString(), context: { type: "DIRECT" } });
    expect(result).toMatchObject({ ok: false, error: { code: "MEMBERSHIP_REQUIRED" } });
    expect(await ConversationModel.countDocuments()).toBe(0);
    expect(getRevalidatedPaths()).toEqual([]);
  });

  it("refuses to send a message and stores nothing", async () => {
    const member = await signedIn({ membership });
    const { conversationId, senderId } = await conversationFor(member.userId);
    const result = await sendMessageAction({ conversationId, body: "Can I still reply?" });
    expect(result).toMatchObject({ ok: false, error: { code: "MEMBERSHIP_REQUIRED" } });
    expect(await MessageModel.countDocuments()).toBe(1);
    expect(await unreadOf(conversationId, senderId)).toBe(0);
  });

  it("refuses to mark a conversation read and leaves it unread", async () => {
    const member = await signedIn({ membership });
    const { conversationId } = await conversationFor(member.userId);
    const result = await markConversationReadAction({ conversationId });
    expect(result).toMatchObject({ ok: false, error: { code: "MEMBERSHIP_REQUIRED" } });
    expect(await unreadOf(conversationId, member.userId)).toBe(1);
  });
});

describe("support view", () => {
  it("is read-only: nothing is sent, started or marked read", async () => {
    const target = await createPasswordUser({ role: "FREELANCER" });
    const { conversationId } = await conversationFor(target.userId);
    await signedIn({ role: "SUPER_ADMIN" });
    expect(await startSupportViewAction({ userId: target.userId, reason: "Member asked about a missing message." })).toMatchObject({ ok: true });

    const profile = await createFreelancerProfile();
    expect(await sendMessageAction({ conversationId, body: "Hello" })).toMatchObject({ ok: false, error: { code: "READ_ONLY" } });
    expect(await markConversationReadAction({ conversationId })).toMatchObject({ ok: false, error: { code: "READ_ONLY" } });
    expect(await startConversationAction({ userId: profile.user.toHexString(), context: { type: "DIRECT" } })).toMatchObject({
      ok: false,
      error: { code: "READ_ONLY" },
    });
    expect(await MessageModel.countDocuments()).toBe(1);
    expect(await unreadOf(conversationId, target.userId)).toBe(1);
    expect(await ConversationModel.countDocuments()).toBe(1);
  });
});
