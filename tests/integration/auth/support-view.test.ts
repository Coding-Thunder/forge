import { describe, expect, it } from "vitest";
import { signOutAction } from "@/server/actions/auth";
import { markAllNotificationsReadAction } from "@/server/actions/notifications";
import { endSupportViewAction, startSupportViewAction } from "@/server/actions/support-view";
import { expireStaleSupportSessions, SUPPORT_VIEW_COOKIE } from "@/server/auth/support-view";
import { getViewer } from "@/server/auth/viewer";
import { AuditLogModel } from "@/server/models/audit-log";
import { NotificationModel } from "@/server/models/notification";
import { SupportSessionModel } from "@/server/models/support-session";
import { UserModel } from "@/server/models/user";
import { setupTestDatabase } from "../../helpers/db";
import { getCookieStore, setCookies } from "../../helpers/next";
import { createPasswordUser, requestFrom, signIn } from "./helpers";

setupTestDatabase();

const REASON = "Customer asked why their proposal is not visible.";

async function adminViewing(options: { adminRole?: "ADMIN" | "SUPER_ADMIN"; targetRole?: "CLIENT" | "FREELANCER" } = {}) {
  const target = await createPasswordUser({ role: options.targetRole ?? "FREELANCER", fullName: "Saanvi Gupta" });
  const admin = await createPasswordUser({ role: options.adminRole ?? "ADMIN", fullName: "Arjun Pillai" });
  await signIn(admin.email);
  requestFrom("198.51.100.50");
  const started = await startSupportViewAction({ userId: target.userId, reason: REASON });
  return { target, admin, started };
}

describe("starting a support view", () => {
  it("records the session, sets a signed httpOnly cookie, audits and redirects to the user's home", async () => {
    const { target, admin, started } = await adminViewing();
    expect(started).toEqual({ ok: true, data: { redirectTo: "/dashboard" } });

    const session = await SupportSessionModel.findOne({ admin: admin.userId }).lean();
    expect(session).toMatchObject({ reason: REASON, canViewMessages: false, endedAt: null, ip: "198.51.100.50" });
    expect(session?.targetUser.toHexString()).toBe(target.userId);
    expect((session?.expiresAt.getTime() ?? 0) - (session?.startedAt.getTime() ?? 0)).toBe(30 * 60 * 1000);

    const write = getCookieStore().writes.find((entry) => entry.name === SUPPORT_VIEW_COOKIE && entry.op === "set");
    expect(write?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 1800, secure: false });
    // The session id plus an HMAC-SHA256 signature (base64url).
    expect(write?.value).toMatch(new RegExp(`^${session?._id.toHexString()}\\.[A-Za-z0-9_-]{43}$`));

    const audit = await AuditLogModel.findOne({ action: "support_view.started" }).lean();
    expect(audit?.actor?.toHexString()).toBe(admin.userId);
    expect(audit?.metadata).toMatchObject({ reason: REASON });
    expect(audit?.supportSession?.toHexString()).toBe(session?._id.toHexString());
  });

  it("shows the target user, read-only, with the banner details", async () => {
    const { target, admin } = await adminViewing({ adminRole: "SUPER_ADMIN", targetRole: "CLIENT" });
    const viewer = await getViewer();
    expect(viewer?.id).toBe(target.userId);
    expect(viewer?.role).toBe("CLIENT");
    expect(viewer?.supportView).toMatchObject({
      adminId: admin.userId,
      adminName: "Arjun Pillai",
      adminRole: "SUPER_ADMIN",
      reason: REASON,
      canViewMessages: true,
    });

    await NotificationModel.create({ user: target.userId, type: "SYSTEM", title: "Hello", body: "Welcome" });
    expect(await markAllNotificationsReadAction({})).toMatchObject({ ok: false, error: { code: "READ_ONLY" } });
    expect(await NotificationModel.countDocuments({ readAt: null })).toBe(1);

    // No activity is recorded for the viewed user.
    expect((await UserModel.findById(target.userId).lean())?.lastActiveAt ?? null).toBeNull();
  });

  it("only lets admins open client or freelancer accounts other than their own, with a reason", async () => {
    const freelancer = await createPasswordUser({ role: "FREELANCER" });
    const otherAdmin = await createPasswordUser({ role: "ADMIN" });
    const client = await createPasswordUser({ role: "CLIENT" });
    await signIn(client.email);
    requestFrom("198.51.100.51");
    expect(await startSupportViewAction({ userId: freelancer.userId, reason: REASON })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });

    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);
    expect(await startSupportViewAction({ userId: otherAdmin.userId, reason: REASON })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    expect(await startSupportViewAction({ userId: admin.userId, reason: REASON })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
    expect(await startSupportViewAction({ userId: freelancer.userId, reason: "short" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { reason: [expect.any(String)] } },
    });
    expect(await startSupportViewAction({ userId: "0123456789abcdef01234567", reason: REASON })).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    expect(await SupportSessionModel.countDocuments()).toBe(0);
  });

  it("replaces an open support view of the same admin", async () => {
    const { admin } = await adminViewing();
    // The admin ends up back in their own account before opening another one.
    const firstCookie = getCookieStore().get(SUPPORT_VIEW_COOKIE)?.value ?? "";
    const second = await createPasswordUser({ role: "CLIENT" });
    setCookies(Object.fromEntries([...getCookieStore()].filter(([name]) => name !== SUPPORT_VIEW_COOKIE).map(([name, cookie]) => [name, cookie.value])));
    expect(await startSupportViewAction({ userId: second.userId, reason: REASON })).toMatchObject({ ok: true });
    const sessions = await SupportSessionModel.find({ admin: admin.userId }).sort({ startedAt: 1 }).lean();
    expect(sessions.map((session) => session.endReason ?? null)).toEqual(["REPLACED", null]);
    expect(firstCookie).not.toBe("");
  });
});

describe("ending a support view", () => {
  it("ends the session, deletes the cookie, audits and returns to the user's admin page", async () => {
    const { target } = await adminViewing();
    const result = await endSupportViewAction({});
    expect(result).toEqual({ ok: true, data: { redirectTo: `/admin/users/${target.userId}` } });
    expect(getCookieStore().has(SUPPORT_VIEW_COOKIE)).toBe(false);
    expect(await SupportSessionModel.findOne().lean()).toMatchObject({ endReason: "ENDED" });
    expect(await AuditLogModel.countDocuments({ action: "support_view.ended" })).toBe(1);
    expect((await getViewer())?.role).toBe("ADMIN");
  });

  it("ends it when the admin signs out", async () => {
    await adminViewing();
    expect(await signOutAction({})).toMatchObject({ ok: true });
    expect(await SupportSessionModel.findOne().lean()).toMatchObject({ endReason: "SIGNED_OUT" });
  });

  it("expires after 30 minutes and records the expiry once", async () => {
    const { admin } = await adminViewing();
    await SupportSessionModel.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await getViewer())?.id).toBe(admin.userId);
    expect((await getViewer())?.supportView).toBeNull();
    expect(await SupportSessionModel.findOne().lean()).toMatchObject({ endReason: "EXPIRED" });
    expect(await AuditLogModel.countDocuments({ action: "support_view.expired" })).toBe(1);
  });

  it("is ignored when the cookie is tampered with or the admin lost the permission", async () => {
    const { admin } = await adminViewing();
    const genuine = getCookieStore().get(SUPPORT_VIEW_COOKIE)?.value ?? "";
    const others = Object.fromEntries(
      [...getCookieStore()].filter(([name]) => name !== SUPPORT_VIEW_COOKIE).map(([name, cookie]) => [name, cookie.value]),
    );

    setCookies({ ...others, [SUPPORT_VIEW_COOKIE]: `${genuine}x` });
    expect((await getViewer())?.id).toBe(admin.userId);

    setCookies({ ...others, [SUPPORT_VIEW_COOKIE]: genuine });
    expect((await getViewer())?.supportView).not.toBeNull();

    await UserModel.updateOne({ _id: admin.userId }, { $set: { role: "CLIENT" } });
    const demoted = await getViewer();
    expect(demoted?.id).toBe(admin.userId);
    expect(demoted?.supportView).toBeNull();
  });

  it("closes forgotten sessions during maintenance", async () => {
    await adminViewing();
    await SupportSessionModel.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 60_000) } });
    expect(await expireStaleSupportSessions()).toBe(1);
    expect(await expireStaleSupportSessions()).toBe(0);
    expect(await AuditLogModel.countDocuments({ action: "support_view.expired" })).toBe(1);
  });
});
