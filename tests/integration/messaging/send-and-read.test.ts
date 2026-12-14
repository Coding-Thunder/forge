import { describe, expect, it } from "vitest";
import { MESSAGE_RATE_LIMIT } from "@/lib/validation/messages";
import { toObjectId } from "@/server/db/dto";
import { waitForPendingEmails } from "@/server/email";
import {
  DemoRestrictedError,
  EmailNotVerifiedError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
  ValidationError,
} from "@/server/errors";
import { ConversationModel } from "@/server/models/conversation";
import { EmailOutboxModel } from "@/server/models/email-outbox";
import { FileModel } from "@/server/models/file";
import { MessageModel } from "@/server/models/message";
import { NotificationModel } from "@/server/models/notification";
import { UserModel, type UserDocument } from "@/server/models/user";
import { consumeRateLimit } from "@/server/security/rate-limit";
import { listMessages } from "@/server/services/messaging/read";
import { ensureConversation, markConversationRead, postSystemMessage, sendMessage } from "@/server/services/messaging/service";
import { assertCanReadFile, storeUpload } from "@/server/storage";
import { actorFromUser, createAdminUser, createClientUser, createConversation, createFreelancerUser } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { fileOf, PDF_BYTES } from "../../unit/auth/file-fixtures";

/**
 * sendMessage and markConversationRead (docs/ARCHITECTURE.md §8, §22):
 * participants only, unread counts and read receipts, one notification per
 * burst, the rate limit, attachment ownership and the demo realm.
 */

setupTestDatabase();

async function pair(options: { clientOverrides?: Parameters<typeof createClientUser>[0] } = {}) {
  const client = await createClientUser({ fullName: "Asha Rao", ...options.clientOverrides });
  const freelancer = await createFreelancerUser({ fullName: "Kabir Menon" });
  const { conversationId } = await ensureConversation({
    participantIds: [client._id.toHexString(), freelancer._id.toHexString()],
    context: { type: "DIRECT" },
    isDemo: false,
  });
  return { client, freelancer, conversationId };
}

function unreadOf(conversation: { unread: { user: { toHexString(): string }; count: number }[] } | null, user: UserDocument): number | undefined {
  return conversation?.unread.find((entry) => entry.user.toHexString() === user._id.toHexString())?.count;
}

function lastReadOf(conversation: { reads: { user: { toHexString(): string }; lastReadAt: Date }[] } | null, user: UserDocument): Date | undefined {
  return conversation?.reads.find((entry) => entry.user.toHexString() === user._id.toHexString())?.lastReadAt;
}

describe("sendMessage", () => {
  it("stores the message and, in one update, the preview, the order and the recipient's unread count", async () => {
    const { client, freelancer, conversationId } = await pair();
    const sent = await sendMessage(actorFromUser(client), { conversationId, body: "  Can we talk about the timeline?\r\nThanks  ", attachmentIds: [] });

    expect(sent).toMatchObject({ conversationId, kind: "USER", senderId: client._id.toHexString(), body: "Can we talk about the timeline?\nThanks", attachments: [], removed: false });
    const stored = await ConversationModel.findById(conversationId).lean();
    expect(stored?.lastMessage).toMatchObject({ body: "Can we talk about the timeline? Thanks" });
    expect(stored?.lastMessage?.sender?.toHexString()).toBe(client._id.toHexString());
    expect(stored?.lastMessageAt.toISOString()).toBe(sent.createdAt);
    expect(unreadOf(stored, freelancer)).toBe(1);
    expect(unreadOf(stored, client)).toBe(0);
    expect(lastReadOf(stored, client)?.getTime()).toBeGreaterThanOrEqual(Date.parse(sent.createdAt));
  });

  it("notifies the recipient once per unread burst, by email when their preferences allow", async () => {
    const { client, freelancer, conversationId } = await pair();
    const actor = actorFromUser(client);
    for (const body of ["Hello", "Are you free tomorrow?", "Around 11 am works for me."]) {
      await sendMessage(actor, { conversationId, body, attachmentIds: [] });
    }
    await waitForPendingEmails();

    const notifications = await NotificationModel.find({ user: freelancer._id, type: "MESSAGE_RECEIVED" }).lean();
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      title: "New message from Asha Rao",
      body: "Hello",
      link: `/dashboard/messages?c=${conversationId}`,
      data: { conversationId },
      readAt: null,
    });
    expect(unreadOf(await ConversationModel.findById(conversationId).lean(), freelancer)).toBe(3);
    expect(await EmailOutboxModel.countDocuments({ to: freelancer.email, category: "MESSAGES" })).toBe(1);

    // Reading the conversation clears the count and the notification; the next message notifies again.
    await markConversationRead(actorFromUser(freelancer), conversationId);
    expect((await NotificationModel.findById(notifications[0]?._id).lean())?.readAt).toBeInstanceOf(Date);
    await sendMessage(actor, { conversationId, body: "One more thing.", attachmentIds: [] });
    expect(await NotificationModel.countDocuments({ user: freelancer._id, type: "MESSAGE_RECEIVED" })).toBe(2);

    // No email when the recipient turned message emails off.
    await UserModel.updateOne({ _id: freelancer._id }, { $set: { "notificationPrefs.emailMessages": false } });
    await markConversationRead(actorFromUser(freelancer), conversationId);
    await sendMessage(actor, { conversationId, body: "Last one.", attachmentIds: [] });
    await waitForPendingEmails();
    expect(await NotificationModel.countDocuments({ user: freelancer._id, type: "MESSAGE_RECEIVED" })).toBe(3);
    expect(await EmailOutboxModel.countDocuments({ to: freelancer.email, category: "MESSAGES" })).toBe(2);
  });

  it("counts every message of a concurrent burst and still notifies once", async () => {
    const { client, freelancer, conversationId } = await pair();
    const actor = actorFromUser(client);
    await Promise.all(["One", "Two", "Three", "Four", "Five"].map((body) => sendMessage(actor, { conversationId, body, attachmentIds: [] })));
    expect(await MessageModel.countDocuments({ conversation: toObjectId(conversationId) })).toBe(5);
    expect(unreadOf(await ConversationModel.findById(conversationId).lean(), freelancer)).toBe(5);
    expect(await NotificationModel.countDocuments({ user: freelancer._id, type: "MESSAGE_RECEIVED" })).toBe(1);
  });

  it("fills in missing read and unread entries of conversations created elsewhere", async () => {
    const conversation = await createConversation();
    const [clientId, freelancerId] = conversation.participants;
    const client = await UserModel.findById(clientId).orFail();
    const freelancer = await UserModel.findById(freelancerId).orFail();
    await sendMessage(actorFromUser(client), { conversationId: conversation._id.toHexString(), body: "Hi", attachmentIds: [] });
    const stored = await ConversationModel.findById(conversation._id).lean();
    expect(stored?.unread).toHaveLength(2);
    expect(stored?.reads).toHaveLength(2);
    expect(unreadOf(stored, freelancer)).toBe(1);
  });

  it("is limited to the conversation's participants", async () => {
    const { conversationId } = await pair();
    const stranger = await createClientUser();
    expect(await catchError(sendMessage(actorFromUser(stranger), { conversationId, body: "Hello", attachmentIds: [] }))).toBeInstanceOf(
      NotFoundError,
    );
    expect(
      await catchError(sendMessage(actorFromUser(stranger), { conversationId: "65f0c0ffee0000000000abcd", body: "Hi", attachmentIds: [] })),
    ).toBeInstanceOf(NotFoundError);
    expect(await catchError(markConversationRead(actorFromUser(stranger), conversationId))).toBeInstanceOf(NotFoundError);
    expect(await MessageModel.countDocuments()).toBe(0);
  });

  it("refuses admins, unverified senders, inactive recipients and empty messages", async () => {
    const { client, freelancer, conversationId } = await pair();
    const admin = await createAdminUser();
    expect(await catchError(sendMessage(actorFromUser(admin), { conversationId, body: "Hi", attachmentIds: [] }))).toBeInstanceOf(ForbiddenError);

    const unverified = actorFromUser(client);
    expect(await catchError(sendMessage({ ...unverified, emailVerified: false }, { conversationId, body: "Hi", attachmentIds: [] }))).toBeInstanceOf(
      EmailNotVerifiedError,
    );
    expect(await catchError(sendMessage(actorFromUser(client), { conversationId, body: "\u0000 ", attachmentIds: [] }))).toBeInstanceOf(
      ValidationError,
    );

    await UserModel.updateOne({ _id: freelancer._id }, { $set: { status: "SUSPENDED" } });
    const refused = await catchError(sendMessage(actorFromUser(client), { conversationId, body: "Hi", attachmentIds: [] }));
    expect(refused).toBeInstanceOf(ForbiddenError);
    expect((refused as ForbiddenError).message).toBe("Kabir Menon's account is not active, so they can't receive messages.");
    expect(await MessageModel.countDocuments()).toBe(0);
  });

  it("allows 30 messages a minute per sender", async () => {
    const { client, conversationId } = await pair();
    // Stay inside one rate-limit window (they are aligned to the minute).
    const toBoundary = 60_000 - (Date.now() % 60_000);
    if (toBoundary < 5_000) await new Promise((resolve) => setTimeout(resolve, toBoundary + 50));
    for (let index = 0; index < MESSAGE_RATE_LIMIT.limit; index += 1) {
      await consumeRateLimit(`messaging:send:user:${client._id.toHexString()}`, MESSAGE_RATE_LIMIT);
    }
    expect(await catchError(sendMessage(actorFromUser(client), { conversationId, body: "Too fast", attachmentIds: [] }))).toBeInstanceOf(
      RateLimitedError,
    );
    expect(await MessageModel.countDocuments()).toBe(0);
  });

  it("attaches the sender's own message files and shares them with the conversation only", async () => {
    const { client, freelancer, conversationId } = await pair();
    const actor = actorFromUser(client);
    const file = await storeUpload(actor, "MESSAGE_ATTACHMENT", fileOf(PDF_BYTES, "scope.pdf"));

    const sent = await sendMessage(actor, { conversationId, body: "", attachmentIds: [file.file] });
    expect(sent.attachments).toEqual([{ file: file.file, url: file.url, name: "scope.pdf", size: file.size, mimeType: "application/pdf" }]);
    expect((await ConversationModel.findById(conversationId).lean())?.lastMessage?.body).toBe("Attachment: scope.pdf");
    const stored = await FileModel.findById(file.file).lean();
    expect(stored?.contexts.map((context) => ({ type: context.type, id: context.id.toHexString() }))).toEqual([
      { type: "CONVERSATION", id: conversationId },
    ]);
    await expect(assertCanReadFile(actorFromUser(freelancer), file.file)).resolves.toBeUndefined();
    expect(await catchError(assertCanReadFile(actorFromUser(await createClientUser()), file.file))).toBeInstanceOf(NotFoundError);
    expect((await NotificationModel.findOne({ user: freelancer._id }).lean())?.body).toBe("Sent you a file.");
  });

  it("refuses files the sender does not own or uploaded for something else", async () => {
    const { client, freelancer, conversationId } = await pair();
    const theirs = await storeUpload(actorFromUser(freelancer), "MESSAGE_ATTACHMENT", fileOf(PDF_BYTES, "theirs.pdf"));
    const brief = await storeUpload(actorFromUser(client), "JOB_ATTACHMENT", fileOf(PDF_BYTES, "brief.pdf"));
    for (const attachmentIds of [[theirs.file], [brief.file], ["65f0c0ffee0000000000abcd"]]) {
      const error = await catchError(sendMessage(actorFromUser(client), { conversationId, body: "See attached", attachmentIds }));
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).fieldErrors?.attachmentIds).toBeDefined();
    }
    expect(await MessageModel.countDocuments()).toBe(0);
    expect((await FileModel.findById(theirs.file).lean())?.contexts).toEqual([]);
  });

  it("keeps real accounts out of demo conversations", async () => {
    const client = await createClientUser();
    const sample = await createFreelancerUser({ isDemo: true });
    const conversation = await createConversation({ participants: [client._id, sample._id], isDemo: true });
    expect(
      await catchError(sendMessage(actorFromUser(client), { conversationId: conversation._id.toHexString(), body: "Hi", attachmentIds: [] })),
    ).toBeInstanceOf(DemoRestrictedError);
    expect(await MessageModel.countDocuments()).toBe(0);
  });
});

describe("markConversationRead and read receipts", () => {
  it("clears the reader's unread count, moves lastReadAt forward only and shows Seen to the sender", async () => {
    const { client, freelancer, conversationId } = await pair();
    const sent = await sendMessage(actorFromUser(client), { conversationId, body: "Draft attached soon.", attachmentIds: [] });

    const before = await listMessages(actorFromUser(client), conversationId);
    expect(Date.parse(before.otherLastReadAt ?? "")).toBeLessThan(Date.parse(sent.createdAt));

    const first = await markConversationRead(actorFromUser(freelancer), conversationId);
    expect(first.changed).toBe(true);
    const stored = await ConversationModel.findById(conversationId).lean();
    expect(unreadOf(stored, freelancer)).toBe(0);
    const after = await listMessages(actorFromUser(client), conversationId);
    expect(Date.parse(after.otherLastReadAt ?? "")).toBeGreaterThanOrEqual(Date.parse(sent.createdAt));

    // Nothing new: nothing changes.
    const again = await markConversationRead(actorFromUser(freelancer), conversationId);
    expect(again).toEqual({ readAt: first.readAt, changed: false });
    expect(lastReadOf(await ConversationModel.findById(conversationId).lean(), freelancer)?.toISOString()).toBe(first.readAt);
  });

  it("does not count system messages as unread", async () => {
    const { freelancer, conversationId } = await pair();
    await postSystemMessage(conversationId, "The contract was accepted.");
    expect(unreadOf(await ConversationModel.findById(conversationId).lean(), freelancer)).toBe(0);
    expect(await NotificationModel.countDocuments()).toBe(0);
  });
});
