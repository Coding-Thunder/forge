import { describe, expect, it } from "vitest";
import { startSupportViewAction } from "@/server/actions/support-view";
import { getViewer, type Viewer } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { ConversationModel } from "@/server/models/conversation";
import { MessageModel } from "@/server/models/message";
import { UserModel } from "@/server/models/user";
import { SUPPORT_CONTENT_NOTICE } from "@/server/services/messaging/access";
import { getConversation, getUnreadTotal, listConversations, listMessages } from "@/server/services/messaging/read";
import { ensureConversation, sendMessage } from "@/server/services/messaging/service";
import {
  actorFromUser,
  createClientProfile,
  createClientUser,
  createConversation,
  createFreelancerProfile,
  createFreelancerUser,
  createJob,
  createProposal,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { createPasswordUser, requestFrom, signIn } from "../auth/helpers";

/**
 * Messaging reads (docs/ARCHITECTURE.md §8, §13): the conversation list,
 * one conversation, cursor pagination and polling, and the support view.
 */

setupTestDatabase();

const PAGE = { page: 1, pageSize: 30 } as const;

async function directConversation(a: { _id: { toHexString(): string } }, b: { _id: { toHexString(): string } }): Promise<string> {
  const { conversationId } = await ensureConversation({
    participantIds: [a._id.toHexString(), b._id.toHexString()],
    context: { type: "DIRECT" },
    isDemo: false,
  });
  return conversationId;
}

describe("listConversations", () => {
  it("lists only the viewer's conversations, latest activity first, with the other person, context, preview and unread count", async () => {
    const client = await createClientUser({ fullName: "Asha Rao" });
    await createClientProfile({ user: client._id, companyName: "Monsoon Analytics" });
    const designer = await createFreelancerProfile({ headline: "Product designer" });
    const developer = await createFreelancerProfile({ headline: "Backend developer" });
    const designerUser = await UserModel.findById(designer.user).orFail();
    const developerUser = await UserModel.findById(developer.user).orFail();

    const job = await createJob({ client: client._id, title: "Redesign the onboarding flow" });
    const proposal = await createProposal({ job: job._id, freelancer: developer.user });
    const { conversationId: aboutProposal } = await ensureConversation({
      participantIds: [client._id.toHexString(), developer.user.toHexString()],
      context: { type: "PROPOSAL", jobId: job._id.toHexString(), proposalId: proposal._id.toHexString() },
      isDemo: false,
    });
    const direct = await directConversation(client, designerUser);
    await sendMessage(actorFromUser(designerUser), { conversationId: direct, body: "Here are the first sketches.", attachmentIds: [] });
    await sendMessage(actorFromUser(client), { conversationId: aboutProposal, body: "Could you start next week?", attachmentIds: [] });
    await sendMessage(actorFromUser(developerUser), { conversationId: aboutProposal, body: "Yes, Monday works.", attachmentIds: [] });
    await sendMessage(actorFromUser(developerUser), { conversationId: aboutProposal, body: "I will share a plan.", attachmentIds: [] });
    await directConversation(designerUser, developerUser);

    const list = await listConversations(actorFromUser(client), PAGE);
    expect(list.total).toBe(2);
    expect(list.unreadTotal).toBe(3);
    expect(list.contentVisible).toBe(true);
    expect(list.items.map((item) => item.id)).toEqual([aboutProposal, direct]);
    expect(list.items[0]).toMatchObject({
      other: { id: developer.user.toHexString(), subtitle: "Backend developer", active: true, role: "FREELANCER" },
      context: { type: "PROPOSAL", label: "Proposal", title: "Redesign the onboarding flow", href: `/client/jobs/${job._id.toHexString()}?proposal=${proposal._id.toHexString()}` },
      lastMessage: { preview: "I will share a plan.", fromViewer: false, system: false },
      unreadCount: 2,
    });
    expect(list.items[0]?.other.profileHref).toMatch(/^\/freelancers\//);
    expect(list.items[1]).toMatchObject({ context: { type: "DIRECT", label: "Direct message", title: null, href: null }, unreadCount: 1 });

    // The freelancer sees the client with their company, and their own last message.
    const theirs = await listConversations(actorFromUser(developerUser), PAGE);
    expect(theirs.items.map((item) => item.id)).toContain(aboutProposal);
    const mine = theirs.items.find((item) => item.id === aboutProposal);
    expect(mine).toMatchObject({
      other: { fullName: "Asha Rao", subtitle: "Monsoon Analytics", profileHref: null },
      context: { href: `/dashboard/applications/${proposal._id.toHexString()}` },
      lastMessage: { fromViewer: true },
      unreadCount: 0,
    });

    expect(await getUnreadTotal(actorFromUser(client))).toBe(3);
    const stranger = await createClientUser();
    expect((await listConversations(actorFromUser(stranger), PAGE)).items).toEqual([]);
  });

  it("searches by the other person's name or company and by job title, never message text", async () => {
    const client = await createClientUser({ fullName: "Asha Rao" });
    await createClientProfile({ user: client._id, companyName: "Kite Logistics" });
    const meera = await createFreelancerUser({ fullName: "Meera Iyer" });
    const rohan = await createFreelancerUser({ fullName: "Rohan Das" });
    const job = await createJob({ client: client._id, title: "Warehouse dashboard (v2)" });
    const withMeera = await directConversation(client, meera);
    const { conversationId: withRohan } = await ensureConversation({
      participantIds: [client._id.toHexString(), rohan._id.toHexString()],
      context: { type: "INVITATION", jobId: job._id.toHexString() },
      isDemo: false,
    });
    await sendMessage(actorFromUser(client), { conversationId: withMeera, body: "Warehouse question", attachmentIds: [] });

    const search = async (q: string) => (await listConversations(actorFromUser(client), { ...PAGE, q })).items.map((item) => item.id);
    expect(await search("meera")).toEqual([withMeera]);
    expect(await search("dashboard (v2")).toEqual([withRohan]);
    expect(await search("Warehouse")).toEqual([withRohan]);
    expect(await search("nobody")).toEqual([]);
    expect(await search(".*")).toEqual([]);
    expect((await listConversations(actorFromUser(meera), { ...PAGE, q: "kite" })).items.map((item) => item.id)).toEqual([withMeera]);
  });
});

describe("getConversation", () => {
  it("returns the conversation to its participants with read receipts and whether they can reply", async () => {
    const client = await createClientUser();
    const freelancer = await createFreelancerUser({ fullName: "Kabir Menon" });
    const conversationId = await directConversation(client, freelancer);

    const detail = await getConversation(actorFromUser(client), conversationId);
    expect(detail).toMatchObject({ id: conversationId, contentVisible: true, canSend: true, sendBlockedReason: null });
    expect(detail.otherLastReadAt).not.toBeNull();

    await UserModel.updateOne({ _id: freelancer._id }, { $set: { status: "SUSPENDED" } });
    expect(await getConversation(actorFromUser(client), conversationId)).toMatchObject({
      canSend: false,
      sendBlockedReason: "Kabir Menon's account is not active, so they can't receive messages.",
      other: { active: false },
    });

    expect(await catchError(getConversation(actorFromUser(await createClientUser()), conversationId))).toBeInstanceOf(NotFoundError);
    expect(await catchError(getConversation(actorFromUser(client), "not-an-id"))).toBeInstanceOf(NotFoundError);
  });

  it("explains why a real account cannot write in a sample conversation", async () => {
    const client = await createClientUser();
    const sample = await createFreelancerUser({ isDemo: true });
    const conversation = await createConversation({ participants: [client._id, sample._id], isDemo: true });
    expect(await getConversation(actorFromUser(client), conversation._id.toHexString())).toMatchObject({
      canSend: false,
      sendBlockedReason: "This is a sample conversation in FORGE's simulated marketplace, so it can't receive messages.",
    });
  });
});

describe("listMessages", () => {
  async function seeded(count: number) {
    const client = await createClientUser();
    const freelancer = await createFreelancerUser();
    const conversationId = await directConversation(client, freelancer);
    const start = Date.parse("2026-12-01T10:00:00.000Z");
    // Three messages share each timestamp, so pages must break ties by id.
    await MessageModel.insertMany(
      Array.from({ length: count }, (_, index) => ({
        conversation: toObjectId(conversationId),
        kind: "USER",
        sender: index % 2 ? client._id : freelancer._id,
        body: `Message ${index + 1}`,
        attachments: [],
        createdAt: new Date(start + Math.floor(index / 3) * 1000),
        updatedAt: new Date(start + Math.floor(index / 3) * 1000),
      })),
    );
    return { client, freelancer, conversationId };
  }

  it("pages backwards with cursors, oldest first within a page, without gaps or repeats", async () => {
    const { client, conversationId } = await seeded(75);
    const viewer = actorFromUser(client);
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await listMessages(viewer, conversationId, cursor ? { before: cursor } : {});
      pages += 1;
      expect(page.items.length).toBeLessThanOrEqual(30);
      const times = page.items.map((item) => Date.parse(item.createdAt));
      expect([...times].sort((a, b) => a - b)).toEqual(times);
      seen.unshift(...page.items.map((item) => item.body));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual(Array.from({ length: 75 }, (_, index) => `Message ${index + 1}`));
    expect(new Set(seen).size).toBe(75);
  });

  it("clamps the page size and refuses broken cursors or both directions at once", async () => {
    const { client, conversationId } = await seeded(60);
    const viewer = actorFromUser(client);
    expect((await listMessages(viewer, conversationId, { limit: 500 })).items).toHaveLength(50);
    expect((await listMessages(viewer, conversationId, { limit: 0 })).items).toHaveLength(1);
    expect(await catchError(listMessages(viewer, conversationId, { before: "garbage" }))).toBeInstanceOf(ValidationError);
    expect(await catchError(listMessages(viewer, conversationId, { after: "yesterday" }))).toBeInstanceOf(ValidationError);
    expect(
      await catchError(listMessages(viewer, conversationId, { before: "x", after: new Date().toISOString() })),
    ).toBeInstanceOf(ValidationError);
    expect(await catchError(listMessages(actorFromUser(await createFreelancerUser()), conversationId))).toBeInstanceOf(NotFoundError);
  });

  it("returns messages newer than `after`, oldest first, and says when there are more than one page", async () => {
    const { client, conversationId } = await seeded(40);
    const viewer = actorFromUser(client);
    const after = new Date(Date.parse("2026-12-01T10:00:00.000Z") + 9 * 1000).toISOString();
    // Timestamps 10 s to 13 s: messages 31 to 40.
    const newer = await listMessages(viewer, conversationId, { after });
    expect(newer.items.map((item) => item.body)).toEqual(Array.from({ length: 10 }, (_, index) => `Message ${index + 31}`));
    expect(newer).toMatchObject({ nextCursor: null, hasNewer: false });

    const many = await listMessages(viewer, conversationId, { after: "2026-11-30T00:00:00.000Z", limit: 25 });
    expect(many.items).toHaveLength(25);
    expect(many.items[0]?.body).toBe("Message 1");
    expect(many.hasNewer).toBe(true);
  });

  it("shows removed messages without their content", async () => {
    const { client, conversationId } = await seeded(1);
    await MessageModel.updateMany({ conversation: toObjectId(conversationId) }, { $set: { deletedAt: new Date() } });
    const [removed] = (await listMessages(actorFromUser(client), conversationId)).items;
    expect(removed).toMatchObject({ removed: true, body: "", attachments: [] });
  });
});

describe("support view", () => {
  const REASON = "Member reported a message they did not send.";

  async function supportViewer(adminRole: "ADMIN" | "SUPER_ADMIN") {
    const member = await createPasswordUser({ role: "FREELANCER", fullName: "Kabir Menon" });
    const memberDoc = await UserModel.findById(member.userId).orFail();
    const client = await createClientUser({ fullName: "Asha Rao" });
    const conversationId = await directConversation(client, memberDoc);
    await sendMessage(actorFromUser(client), { conversationId, body: "Did you get my last file?", attachmentIds: [] });

    const admin = await createPasswordUser({ role: adminRole, fullName: "Arjun Pillai" });
    await signIn(admin.email);
    requestFrom("198.51.100.70");
    expect(await startSupportViewAction({ userId: member.userId, reason: REASON })).toMatchObject({ ok: true });
    const viewer = (await getViewer()) as Viewer;
    expect(viewer.supportView?.canViewMessages).toBe(adminRole === "SUPER_ADMIN");
    return { viewer, conversationId, admin, member };
  }

  async function unreadOfMember(conversationId: string, memberId: string): Promise<number | undefined> {
    const stored = await ConversationModel.findById(conversationId).lean();
    return stored?.unread.find((entry) => entry.user.toHexString() === memberId)?.count;
  }

  it("shows an Admin the list metadata only, audits each conversation opened and marks nothing read", async () => {
    const { viewer, conversationId, admin, member } = await supportViewer("ADMIN");

    const list = await listConversations(viewer, PAGE);
    expect(list.contentVisible).toBe(false);
    expect(list.items[0]).toMatchObject({ id: conversationId, lastMessage: { preview: null }, unreadCount: 1 });

    const detail = await getConversation(viewer, conversationId);
    expect(detail).toMatchObject({ contentVisible: false, canSend: false, sendBlockedReason: "Support view is read-only, so messages can't be sent." });
    const error = await catchError(listMessages(viewer, conversationId));
    expect(error).toBeInstanceOf(ForbiddenError);
    expect((error as ForbiddenError).message).toBe(SUPPORT_CONTENT_NOTICE);

    const audits = await AuditLogModel.find({ action: "support_view.conversation_viewed" }).lean();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ targetType: "conversation", targetId: conversationId, metadata: { contentVisible: false } });
    expect(audits[0]?.actor?.toHexString()).toBe(admin.userId);
    expect(audits[0]?.targetUser?.toHexString()).toBe(member.userId);
    expect(audits[0]?.supportSession?.toHexString()).toBe(viewer.supportView?.sessionId);
    expect(await unreadOfMember(conversationId, member.userId)).toBe(1);
  });

  it("lets a Super Admin read the messages, auditing every opening but not every poll", async () => {
    const { viewer, conversationId, member } = await supportViewer("SUPER_ADMIN");
    const audited = () => AuditLogModel.find({ action: "support_view.conversation_viewed", targetId: conversationId }).lean();

    // Reading messages straight away (the API) is recorded too.
    const page = await listMessages(viewer, conversationId);
    expect(page.items.map((item) => item.body)).toEqual(["Did you get my last file?"]);
    expect(await audited()).toHaveLength(1);

    expect((await listConversations(viewer, PAGE)).items[0]?.lastMessage?.preview).toBe("Did you get my last file?");
    await getConversation(viewer, conversationId);
    await listMessages(viewer, conversationId, { after: new Date(0).toISOString() });
    await listMessages(viewer, conversationId);
    expect(await audited()).toHaveLength(2);
    await getConversation(viewer, conversationId);
    const audits = await audited();
    expect(audits).toHaveLength(3);
    expect(audits[0]?.metadata).toMatchObject({ contentVisible: true });
    expect(await unreadOfMember(conversationId, member.userId)).toBe(1);
  });
});
