import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import ClientMessagesPage from "@/app/client/messages/page";
import ClientNotificationsPage from "@/app/client/notifications/page";
import FreelancerMessagesPage from "@/app/dashboard/messages/page";
import FreelancerNotificationsPage from "@/app/dashboard/notifications/page";
import { MessagesScreen } from "@/components/messages/messages-screen";
import { MessagesWorkspace, type MessagesWorkspaceProps } from "@/components/messages/messages-workspace";
import { NotificationsScreen } from "@/components/notifications/notifications-screen";
import { NotificationList, type NotificationDayGroup } from "@/components/notifications/notification-list";
import { startSupportViewAction } from "@/server/actions/support-view";
import { getViewer, type Viewer } from "@/server/auth/viewer";
import { AuditLogModel } from "@/server/models/audit-log";
import { ConversationModel } from "@/server/models/conversation";
import { NotificationModel } from "@/server/models/notification";
import { notify } from "@/server/notifications";
import { ensureConversation, sendMessage } from "@/server/services/messaging/service";
import { actorFromUser, createClientUser, createFreelancerUser, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { expectRedirect, setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, requestFrom, signIn } from "../auth/helpers";

/**
 * The messages and notifications pages (docs/ARCHITECTURE.md §18, §24):
 * notifications are membership exempt, messages are not; rendering never
 * marks anything read; the support view is audited.
 */

setupTestDatabase();

const WITHOUT_ACCESS = ["none", "pending", "failed", "expired"] as const satisfies readonly MembershipFixture[];
const NO_PARAMS = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };

async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}) {
  const user = await createPasswordUser({ role: "FREELANCER", ...options });
  await signIn(user.email);
  requestFrom("198.51.100.40");
  return user;
}

function onPage(pathname: string, search = ""): void {
  setRequestHeaders({ "x-forge-pathname": pathname, "x-forge-search": search, "x-forwarded-for": "198.51.100.40" });
}

/** The element of `type` inside a rendered server component tree (one level of fragments). */
function findElement<P>(tree: unknown, type: unknown): ReactElement<P> | null {
  if (!isValidElement<{ children?: ReactNode }>(tree)) return null;
  if (tree.type === type) return tree as ReactElement<P>;
  const children = tree.props.children;
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = findElement<P>(child, type);
    if (found) return found;
  }
  return null;
}

async function currentViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) throw new Error("expected a signed-in viewer");
  return viewer;
}

describe("notifications pages (membership exempt)", () => {
  it.each(WITHOUT_ACCESS)("%s: both areas render the notifications without sending anyone to /membership", async (membership) => {
    const freelancer = await signedIn({ role: "FREELANCER", membership });
    await notify({ userId: freelancer.userId, type: "SUBSCRIPTION_EXPIRED", title: "Your membership ended", body: "Renew to keep applying." });
    onPage("/dashboard/notifications");
    await expect(FreelancerNotificationsPage(NO_PARAMS)).resolves.toBeTruthy();
    const tree = await NotificationsScreen({ viewer: await currentViewer(), basePath: "/dashboard/notifications", searchParams: {} });
    const list = findElement<{ groups: NotificationDayGroup[] }>(tree, NotificationList);
    expect(list?.props.groups.flatMap((group) => group.items.map((item) => item.title))).toEqual(["Your membership ended"]);

    await signedIn({ role: "CLIENT", membership });
    onPage("/client/notifications");
    await expect(ClientNotificationsPage(NO_PARAMS)).resolves.toBeTruthy();
    await expect(NotificationsScreen({ viewer: await currentViewer(), basePath: "/client/notifications", searchParams: { filter: "unread" } })).resolves.toBeTruthy();
  });

  it("lists unread notifications only on the Unread tab and marks nothing read by rendering", async () => {
    const member = await signedIn({ role: "CLIENT" });
    await notify({ userId: member.userId, type: "PROPOSAL_RECEIVED", title: "New proposal", body: "Kabir applied." });
    await notify({ userId: member.userId, type: "MESSAGE_RECEIVED", title: "New message", body: "Hello" });
    await NotificationModel.updateOne({ title: "New proposal" }, { $set: { readAt: new Date() } });
    const viewer = await currentViewer();

    const unread = await NotificationsScreen({ viewer, basePath: "/client/notifications", searchParams: { filter: "unread" } });
    const items = findElement<{ groups: NotificationDayGroup[] }>(unread, NotificationList)?.props.groups.flatMap((group) => group.items);
    expect(items?.map((item) => item.title)).toEqual(["New message"]);
    expect(await NotificationModel.countDocuments({ readAt: null })).toBe(1);
  });
});

describe("messages pages (membership required)", () => {
  it.each(WITHOUT_ACCESS)("%s: both areas send the member to /membership", async (membership) => {
    await signedIn({ role: "FREELANCER", membership });
    onPage("/dashboard/messages");
    await expectRedirect(FreelancerMessagesPage(NO_PARAMS), "/membership");
    await signedIn({ role: "CLIENT", membership });
    onPage("/client/messages");
    await expectRedirect(ClientMessagesPage(NO_PARAMS), "/membership");
  });

  it("opens the conversation from ?c= without marking it read, and reports unknown ids", async () => {
    const member = await signedIn({ role: "FREELANCER" });
    const client = await createClientUser({ fullName: "Asha Rao" });
    const { conversationId } = await ensureConversation({
      participantIds: [client._id.toHexString(), member.userId],
      context: { type: "DIRECT" },
      isDemo: false,
    });
    await sendMessage(actorFromUser(client), { conversationId, body: "Are you available?", attachmentIds: [] });
    const viewer = await currentViewer();

    const tree = await MessagesScreen({ viewer, basePath: "/dashboard/messages", searchParams: { c: conversationId } });
    const workspace = findElement<MessagesWorkspaceProps>(tree, MessagesWorkspace);
    expect(workspace?.props.list.items.map((item) => item.id)).toEqual([conversationId]);
    expect(workspace?.props.selected).toMatchObject({ status: "found", conversation: { id: conversationId, canSend: true } });
    const selected = workspace?.props.selected;
    expect(selected?.status === "found" ? selected.page?.items.map((item) => item.body) : null).toEqual(["Are you available?"]);
    expect(workspace?.props.canAttach).toBe(true);
    const unread = (await ConversationModel.findById(conversationId).lean())?.unread.find((entry) => entry.user.toHexString() === member.userId);
    expect(unread?.count).toBe(1);

    const missing = findElement<MessagesWorkspaceProps>(
      await MessagesScreen({ viewer, basePath: "/dashboard/messages", searchParams: { c: "65f0c0ffee0000000000abcd" } }),
      MessagesWorkspace,
    );
    expect(missing?.props.selected).toEqual({ status: "missing", id: "65f0c0ffee0000000000abcd" });
    const invalid = findElement<MessagesWorkspaceProps>(
      await MessagesScreen({ viewer, basePath: "/dashboard/messages", searchParams: { c: "nope", q: "  asha  " } }),
      MessagesWorkspace,
    );
    expect(invalid?.props).toMatchObject({ selected: { status: "missing", id: "nope" }, q: "asha" });
  });

  it("shows an Admin's support view the conversation without content and audits it", async () => {
    const member = await createPasswordUser({ role: "CLIENT" });
    const freelancer = await createFreelancerUser();
    const { conversationId } = await ensureConversation({
      participantIds: [member.userId, freelancer._id.toHexString()],
      context: { type: "DIRECT" },
      isDemo: false,
    });
    const admin = await signedIn({ role: "ADMIN" });
    expect(await startSupportViewAction({ userId: member.userId, reason: "Checking a reported conversation." })).toMatchObject({ ok: true });

    const tree = await MessagesScreen({ viewer: await currentViewer(), basePath: "/client/messages", searchParams: { c: conversationId } });
    const workspace = findElement<MessagesWorkspaceProps>(tree, MessagesWorkspace);
    expect(workspace?.props.selected).toMatchObject({ status: "found", page: null, conversation: { contentVisible: false, canSend: false } });
    expect(workspace?.props.canAttach).toBe(false);
    const audit = await AuditLogModel.findOne({ action: "support_view.conversation_viewed" }).lean();
    expect(audit?.actor?.toHexString()).toBe(admin.userId);
    expect(audit?.targetId).toBe(conversationId);
  });
});
