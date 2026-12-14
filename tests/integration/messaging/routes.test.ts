import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as getMessages } from "@/app/api/conversations/[id]/messages/route";
import { GET as getConversations } from "@/app/api/conversations/route";
import { startSupportViewAction } from "@/server/actions/support-view";
import { toObjectId } from "@/server/db/dto";
import { ConversationModel } from "@/server/models/conversation";
import { MessageModel } from "@/server/models/message";
import { UserModel } from "@/server/models/user";
import type { ConversationListDTO, MessagePageDTO } from "@/server/services/messaging/types";
import { ensureConversation, sendMessage } from "@/server/services/messaging/service";
import { actorFromUser, createClientUser, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { createPasswordUser, requestFrom, signIn } from "../auth/helpers";

/**
 * GET /api/conversations and GET /api/conversations/<id>/messages
 * (docs/ARCHITECTURE.md §14, §18, §20): session, role, membership,
 * participation, the support view and polling with `after`.
 */

setupTestDatabase();

const ORIGIN = "http://localhost:3000";
const WITHOUT_ACCESS = ["none", "pending", "failed", "expired"] as const satisfies readonly MembershipFixture[];

async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}) {
  const user = await createPasswordUser({ role: "FREELANCER", ...options });
  await signIn(user.email);
  requestFrom("198.51.100.80");
  return user;
}

/** A conversation between the signed-in member and a new client, with `count` messages sent by the client. */
async function conversationWith(memberId: string, count = 1): Promise<string> {
  const client = await createClientUser({ fullName: "Asha Rao" });
  const { conversationId } = await ensureConversation({
    participantIds: [client._id.toHexString(), memberId],
    context: { type: "DIRECT" },
    isDemo: false,
  });
  for (let index = 0; index < count; index += 1) {
    await sendMessage(actorFromUser(client), { conversationId, body: `Message ${index + 1}`, attachmentIds: [] });
  }
  return conversationId;
}

/** `count` stored messages one second apart (more than the sending rate limit allows in a test). */
async function seedMessages(conversationId: string, senderId: string, count: number): Promise<void> {
  const start = Date.now() - count * 1000;
  await MessageModel.insertMany(
    Array.from({ length: count }, (_, index) => ({
      conversation: toObjectId(conversationId),
      kind: "USER",
      sender: toObjectId(senderId),
      body: `Message ${index + 1}`,
      attachments: [],
      createdAt: new Date(start + index * 1000),
      updatedAt: new Date(start + index * 1000),
    })),
  );
}

function list(query = ""): Promise<Response> {
  return getConversations(new NextRequest(`${ORIGIN}/api/conversations${query}`));
}

function messages(conversationId: string, query = ""): Promise<Response> {
  return getMessages(new NextRequest(`${ORIGIN}/api/conversations/${conversationId}/messages${query}`), {
    params: Promise.resolve({ id: conversationId }),
  });
}

async function errorOf(response: Response): Promise<{ code?: string; message?: string } | undefined> {
  return ((await response.json()) as { error?: { code?: string; message?: string } }).error;
}

describe("authorization", () => {
  it("answers 401 when signed out and 403 to staff accounts", async () => {
    const someone = await createClientUser();
    const conversationId = await conversationWith(someone._id.toHexString());
    expect((await list()).status).toBe(401);
    expect((await messages(conversationId)).status).toBe(401);

    await signedIn({ role: "ADMIN" });
    expect((await list()).status).toBe(403);
    expect((await messages(conversationId)).status).toBe(403);
  });

  it.each(WITHOUT_ACCESS)("%s: answers 402 and changes nothing", async (membership) => {
    const member = await signedIn({ membership });
    const conversationId = await conversationWith(member.userId, 2);
    const before = await ConversationModel.findById(conversationId).lean();

    for (const response of [await list(), await messages(conversationId), await messages(conversationId, "?after=2020-01-01T00:00:00.000Z")]) {
      expect(response.status).toBe(402);
      expect((await errorOf(response))?.code).toBe("MEMBERSHIP_REQUIRED");
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    const after = await ConversationModel.findById(conversationId).lean();
    expect(after?.unread).toEqual(before?.unread);
    expect(after?.reads).toEqual(before?.reads);
  });

  it("answers 404 for conversations the member is not part of, or ids that are not ids", async () => {
    await signedIn();
    const other = await createClientUser();
    const theirs = await conversationWith(other._id.toHexString());
    for (const response of [await messages(theirs), await messages("not-an-id"), await messages("65f0c0ffee0000000000abcd")]) {
      expect(response.status).toBe(404);
      expect(await errorOf(response)).toMatchObject({ code: "NOT_FOUND", message: "Conversation not found." });
    }
  });
});

describe("GET /api/conversations", () => {
  it("lists the member's conversations without caching, and searches", async () => {
    const member = await signedIn({ membership: "active" });
    const conversationId = await conversationWith(member.userId, 2);
    await conversationWith((await createClientUser())._id.toHexString());

    const response = await list();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = (await response.json()) as ConversationListDTO;
    expect(body).toMatchObject({ total: 1, unreadTotal: 2, contentVisible: true, page: 1 });
    expect(body.items[0]).toMatchObject({ id: conversationId, other: { fullName: "Asha Rao" }, unreadCount: 2 });

    expect(((await (await list("?q=asha")).json()) as ConversationListDTO).total).toBe(1);
    expect(((await (await list("?q=nobody")).json()) as ConversationListDTO).total).toBe(0);
    // Reading the list never marks anything read.
    expect((await ConversationModel.findById(conversationId).lean())?.unread.find((entry) => entry.user.toHexString() === member.userId)?.count).toBe(2);
  });
});

describe("GET /api/conversations/<id>/messages", () => {
  it("returns the latest page, older pages by cursor and newer messages by `after`", async () => {
    const member = await signedIn();
    const conversationId = await conversationWith(member.userId, 0);
    const client = await UserModel.findOne({ fullName: "Asha Rao" }).orFail();
    await seedMessages(conversationId, client._id.toHexString(), 35);

    const latest = (await (await messages(conversationId)).json()) as MessagePageDTO;
    expect(latest.items).toHaveLength(30);
    expect(latest.items.at(-1)?.body).toBe("Message 35");
    expect(latest.nextCursor).toEqual(expect.any(String));

    const older = (await (await messages(conversationId, `?before=${latest.nextCursor ?? ""}`)).json()) as MessagePageDTO;
    expect(older.items.map((item) => item.body)).toEqual(["Message 1", "Message 2", "Message 3", "Message 4", "Message 5"]);
    expect(older.nextCursor).toBeNull();

    const newest = await MessageModel.findOne({ conversation: conversationId }).sort({ createdAt: -1, _id: -1 }).lean();
    const response = await messages(conversationId, `?after=${encodeURIComponent((newest?.createdAt ?? new Date()).toISOString())}`);
    expect(response.status).toBe(200);
    expect(((await response.json()) as MessagePageDTO).items).toEqual([]);

    const sent = await sendMessage(actorFromUser(client), { conversationId, body: "Just checking in.", attachmentIds: [] });
    const polled = (await (await messages(conversationId, `?after=${encodeURIComponent((newest?.createdAt ?? new Date()).toISOString())}`)).json()) as MessagePageDTO;
    expect(polled.items.map((item) => item.id)).toEqual([sent.id]);
    expect(polled.hasNewer).toBe(false);
  });

  it("answers 422 to malformed cursors and times", async () => {
    const member = await signedIn();
    const conversationId = await conversationWith(member.userId);
    for (const query of ["?before=%%%", "?after=soon", "?before=abc&after=2026-01-01T00:00:00.000Z"]) {
      const response = await messages(conversationId, query);
      expect(response.status, query).toBe(422);
      expect((await errorOf(response))?.code).toBe("VALIDATION");
    }
  });
});

describe("support view", () => {
  async function viewing(adminRole: "ADMIN" | "SUPER_ADMIN") {
    const member = await createPasswordUser({ role: "CLIENT" });
    const conversationId = await conversationWith(member.userId);
    const admin = await createPasswordUser({ role: adminRole });
    await signIn(admin.email);
    requestFrom("198.51.100.81");
    expect(await startSupportViewAction({ userId: member.userId, reason: "Checking a reported conversation." })).toMatchObject({ ok: true });
    return conversationId;
  }

  it("gives an Admin the list without previews and no message content", async () => {
    const conversationId = await viewing("ADMIN");
    const body = (await (await list()).json()) as ConversationListDTO;
    expect(body).toMatchObject({ contentVisible: false, total: 1 });
    expect(body.items[0]?.lastMessage?.preview).toBeNull();
    const response = await messages(conversationId);
    expect(response.status).toBe(403);
    expect((await errorOf(response))?.code).toBe("FORBIDDEN");
  });

  it("gives a Super Admin the messages", async () => {
    const conversationId = await viewing("SUPER_ADMIN");
    const response = await messages(conversationId);
    expect(response.status).toBe(200);
    expect(((await response.json()) as MessagePageDTO).items.map((item) => item.body)).toEqual(["Message 1"]);
  });
});
