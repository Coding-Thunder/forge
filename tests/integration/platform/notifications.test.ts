import { describe, expect, it } from "vitest";
import { GET as summaryRoute } from "@/app/api/notifications/summary/route";
import { markAllNotificationsReadAction, markNotificationsReadAction } from "@/server/actions/notifications";
import { withTransaction } from "@/server/db/transaction";
import { waitForPendingEmails } from "@/server/email";
import { EmailOutboxModel } from "@/server/models/email-outbox";
import { NotificationModel } from "@/server/models/notification";
import {
  getNotificationSummary,
  internalLink,
  listNotifications,
  markNotificationsRead,
  notify,
} from "@/server/notifications";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { getRevalidatedPaths } from "../../helpers/next";
import { actorFromUser, createUser } from "../../factories";
import { createPasswordUser, signIn } from "../auth/helpers";

setupTestDatabase();

describe("notify", () => {
  it("stores the notification and emails the user", async () => {
    const user = await createUser({ fullName: "Vikram Joshi" });
    await notify({
      userId: user._id.toHexString(),
      type: "PROPOSAL_RECEIVED",
      title: "New proposal for Logo design",
      body: "Meera sent a proposal.",
      link: "/client/jobs/abc/proposals",
      data: { jobId: "abc" },
      email: { subject: "You have a new proposal", category: "PROPOSALS" },
    });
    const stored = await NotificationModel.findOne({ user: user._id }).lean();
    expect(stored).toMatchObject({
      type: "PROPOSAL_RECEIVED",
      title: "New proposal for Logo design",
      link: "/client/jobs/abc/proposals",
      data: { jobId: "abc" },
      isDemo: false,
      readAt: null,
    });
    const email = await EmailOutboxModel.findOne({ to: user.email }).lean();
    expect(email).toMatchObject({ subject: "You have a new proposal", category: "PROPOSALS", status: "SENT" });
    expect(email?.text).toContain("http://localhost:3000/client/jobs/abc/proposals");
  });

  it("respects email preferences, never emails demo users and drops external links", async () => {
    const optedOut = await createUser({ notificationPrefs: { emailMessages: false, emailProposals: true, emailContracts: true, emailMarketing: false } });
    const demo = await createUser({ isDemo: true });
    await notify({
      userId: optedOut._id.toHexString(),
      type: "MESSAGE_RECEIVED",
      title: "New message",
      body: "You have a new message.",
      link: "https://evil.example/phish",
      email: { subject: "New message", category: "MESSAGES" },
    });
    await notify({
      userId: optedOut._id.toHexString(),
      type: "ACCOUNT_UPDATED",
      title: "Password changed",
      body: "Your password was changed.",
      email: { subject: "Password changed", category: "ACCOUNT" },
    });
    await notify({
      userId: demo._id.toHexString(),
      type: "PROPOSAL_RECEIVED",
      title: "Demo proposal",
      body: "A demo proposal.",
      email: { subject: "Demo", category: "PROPOSALS" },
    });
    expect((await NotificationModel.findOne({ type: "MESSAGE_RECEIVED" }).lean())?.link).toBeNull();
    expect((await EmailOutboxModel.find().lean()).map((email) => email.subject)).toEqual(["Password changed"]);
    expect((await NotificationModel.findOne({ user: demo._id }).lean())?.isDemo).toBe(true);
  });

  it("writes inside the caller's transaction and emails only after it commits", async () => {
    const user = await createUser();
    const input = {
      userId: user._id.toHexString(),
      type: "CONTRACT_OFFERED" as const,
      title: "Contract offer",
      body: "You have a new contract offer.",
      email: { subject: "Contract offer", category: "CONTRACTS" as const },
    };
    await catchError(
      withTransaction(async (session) => {
        await notify({ ...input, session });
        throw new Error("roll back");
      }),
    );
    await waitForPendingEmails();
    expect(await NotificationModel.countDocuments()).toBe(0);
    expect(await EmailOutboxModel.countDocuments()).toBe(0);

    await withTransaction(async (session) => {
      await notify({ ...input, session });
    });
    await waitForPendingEmails();
    expect(await NotificationModel.countDocuments()).toBe(1);
    expect(await EmailOutboxModel.findOne().lean()).toMatchObject({ status: "SENT", subject: "Contract offer" });
  });

  it("skips missing recipients", async () => {
    await notify({ userId: "0123456789abcdef01234567", type: "SYSTEM", title: "Hello", body: "World" });
    expect(await NotificationModel.countDocuments()).toBe(0);
  });

  it("accepts internal paths only", () => {
    expect(internalLink("/dashboard/contracts/1")).toBe("/dashboard/contracts/1");
    expect(internalLink("//evil.example")).toBeNull();
    expect(internalLink("https://evil.example")).toBeNull();
    expect(internalLink("/\\evil.example")).toBeNull();
    expect(internalLink("javascript:alert(1)")).toBeNull();
    expect(internalLink(null)).toBeNull();
  });
});

describe("reading and marking notifications", () => {
  async function seed() {
    const user = await createUser();
    const other = await createUser();
    for (let index = 0; index < 7; index += 1) {
      await NotificationModel.create({
        user: user._id,
        type: "SYSTEM",
        title: `Update ${index}`,
        body: "Body",
        createdAt: new Date(Date.now() - (7 - index) * 60_000),
      });
    }
    await NotificationModel.create({ user: other._id, type: "SYSTEM", title: "Not yours", body: "Body" });
    return { user, other };
  }

  it("summarises unread notifications and lists them newest first", async () => {
    const { user } = await seed();
    const viewer = actorFromUser(user);
    const summary = await getNotificationSummary(viewer);
    expect(summary.unreadCount).toBe(7);
    expect(summary.latest.map((item) => item.title)).toEqual(["Update 6", "Update 5", "Update 4", "Update 3", "Update 2"]);
    expect(summary.latest[0]).toEqual({
      id: expect.stringMatching(/^[a-f0-9]{24}$/),
      type: "SYSTEM",
      title: "Update 6",
      body: "Body",
      link: null,
      readAt: null,
      createdAt: expect.any(String),
      isDemo: false,
      data: null,
    });

    const page = await listNotifications(viewer, { page: 2, pageSize: 5 });
    expect(page.items.map((item) => item.title)).toEqual(["Update 1", "Update 0"]);
    expect(page.total).toBe(7);
  });

  it("marks only the actor's own notifications", async () => {
    const { user, other } = await seed();
    const actor = actorFromUser(user);
    const theirs = await NotificationModel.findOne({ user: other._id }).lean();
    const mine = await NotificationModel.find({ user: user._id }).sort({ createdAt: 1 }).limit(2).lean();
    const ids = [...mine.map((item) => item._id.toHexString()), theirs?._id.toHexString() ?? "", "nonsense"];
    expect(await markNotificationsRead(actor, ids)).toBe(2);
    expect(await NotificationModel.countDocuments({ user: other._id, readAt: null })).toBe(1);
    expect(await markNotificationsRead(actor, "all")).toBe(5);
    expect(await markNotificationsRead(actor, "all")).toBe(0);
    expect(await markNotificationsRead(actor, [])).toBe(0);
  });
});

describe("notification actions and the summary route", () => {
  it("marks read through the actions and refreshes the notification pages, without a membership", async () => {
    const account = await createPasswordUser();
    await signIn(account.email);
    const created = await NotificationModel.create([
      { user: account.userId, type: "SYSTEM", title: "One", body: "Body" },
      { user: account.userId, type: "SYSTEM", title: "Two", body: "Body" },
    ]);
    expect(await markNotificationsReadAction({ ids: [created[0]!._id.toHexString()] })).toEqual({ ok: true, data: { updated: 1 } });
    expect(getRevalidatedPaths()).toEqual(["/dashboard/notifications", "/client/notifications"]);
    expect(await markAllNotificationsReadAction({})).toEqual({ ok: true, data: { updated: 1 } });
    expect(await markNotificationsReadAction({ ids: [] })).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
  });

  it("serves the bell summary to signed-in users only, members or not", async () => {
    expect((await summaryRoute()).status).toBe(401);
    const account = await createPasswordUser();
    await signIn(account.email);
    await NotificationModel.create({ user: account.userId, type: "SYSTEM", title: "Hello", body: "Body" });
    const response = await summaryRoute();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = (await response.json()) as { unreadCount: number; latest: { title: string }[] };
    expect(body.unreadCount).toBe(1);
    expect(body.latest.map((item) => item.title)).toEqual(["Hello"]);
  });
});
