import { describe, expect, it } from "vitest";
import { parseJobSearchParams } from "@/lib/validation/marketplace";
import { changeUserStatusAction } from "@/server/actions/admin/users";
import { getAuth } from "@/server/auth/auth";
import { getViewer } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { ConflictError, DemoRestrictedError, ForbiddenError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { JobModel } from "@/server/models/job";
import { NotificationModel } from "@/server/models/notification";
import { ProposalModel } from "@/server/models/proposal";
import { UserModel } from "@/server/models/user";
import {
  changeUserRole,
  changeUserStatus,
  getAdminUserDetail,
  listAdminUsers,
  parseAdminUserFilters,
  signOutUserEverywhere,
} from "@/server/services/admin/users";
import { searchJobs } from "@/server/services/marketplace/jobs";
import { actorFromUser, createAdminUser, createJob, createPlatformSettings, createProposal, createUser } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { getRevalidatedPaths } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";

setupTestDatabase();

const PAGE = { page: 1, pageSize: 20 };

async function sessionCount(userId: string): Promise<number> {
  const context = await (await getAuth()).$context;
  return (await context.internalAdapter.listSessions(userId)).length;
}

async function superAdmin() {
  return actorFromUser(await createUser({ role: "SUPER_ADMIN", username: null }));
}

describe("suspending, banning and reactivating", () => {
  it("suspends: signs the person out, pauses their open jobs, records the reason and tells them", async () => {
    const admin = actorFromUser(await createAdminUser());
    const client = await createPasswordUser({ role: "CLIENT" });
    await signIn(client.email);
    expect(await sessionCount(client.userId)).toBe(1);
    const clientId = toObjectId(client.userId);
    const open = await createJob({ client: clientId });
    const draft = await createJob({ client: clientId, status: "DRAFT", publishedAt: null });

    const result = await changeUserStatus(admin, { userId: client.userId, action: "SUSPEND", reason: "  Several scam reports  " });

    expect(result.status).toBe("SUSPENDED");
    expect(result.listings?.jobsPaused).toBe(1);
    const user = await UserModel.findById(client.userId).lean();
    expect(user).toMatchObject({ status: "SUSPENDED", statusReason: "Several scam reports" });
    expect(await sessionCount(client.userId)).toBe(0);
    expect((await JobModel.findById(open._id).lean())?.status).toBe("PAUSED");
    expect((await JobModel.findById(draft._id).lean())?.status).toBe("DRAFT");

    const audit = await AuditLogModel.findOne({ action: "user.suspended" }).lean();
    expect(audit?.actor?.toHexString()).toBe(admin.id);
    expect(audit?.targetUser?.toHexString()).toBe(client.userId);
    expect(audit?.metadata).toMatchObject({ reason: "Several scam reports", from: "ACTIVE", to: "SUSPENDED" });
    const notices = await NotificationModel.find({ user: clientId, type: "ACCOUNT_UPDATED" }).lean();
    expect(notices).toHaveLength(1);
    expect(notices[0]?.body).toContain("Several scam reports");
  });

  it("bans: closes the person's jobs and withdraws their open proposals", async () => {
    const admin = await superAdmin();
    const freelancer = await createUser({ role: "FREELANCER" });
    const proposal = await createProposal({ freelancer: freelancer._id });
    const clientOfTheirOwn = await createJob({ client: freelancer._id });

    const result = await changeUserStatus(admin, { userId: freelancer._id.toHexString(), action: "BAN", reason: "Fake identity" });

    expect(result.status).toBe("BANNED");
    expect(result.listings).toMatchObject({ jobsClosed: 1, proposalsWithdrawn: 1 });
    expect((await JobModel.findById(clientOfTheirOwn._id).lean())?.status).toBe("CLOSED");
    expect((await ProposalModel.findById(proposal._id).lean())?.status).toBe("WITHDRAWN");
    expect(await AuditLogModel.countDocuments({ action: "user.banned" })).toBe(1);
  });

  it("reactivates a suspended account and refuses changes that do not apply", async () => {
    const admin = actorFromUser(await createAdminUser());
    const member = await createUser({ role: "CLIENT", status: "SUSPENDED", statusReason: "Spam" });
    const id = member._id.toHexString();

    expect(await catchError(changeUserStatus(admin, { userId: id, action: "SUSPEND", reason: "Again" }))).toBeInstanceOf(ConflictError);
    const result = await changeUserStatus(admin, { userId: id, action: "REACTIVATE", reason: "Appeal accepted" });
    expect(result).toEqual({ status: "ACTIVE", listings: null, isDemo: false });
    expect(await UserModel.findById(id).lean()).toMatchObject({ status: "ACTIVE", statusReason: null });
    expect(await catchError(changeUserStatus(admin, { userId: id, action: "REACTIVATE", reason: "Again" }))).toBeInstanceOf(ConflictError);
    expect(await AuditLogModel.countDocuments({ action: "user.reactivated", targetUser: member._id })).toBe(1);
  });

  it("refuses to act on your own account", async () => {
    const adminUser = await createAdminUser();
    const admin = actorFromUser(adminUser);
    expect(
      await catchError(changeUserStatus(admin, { userId: adminUser._id.toHexString(), action: "SUSPEND", reason: "Testing" })),
    ).toBeInstanceOf(ForbiddenError);
    expect((await UserModel.findById(adminUser._id).lean())?.status).toBe("ACTIVE");
  });

  it("suspends a sample account to hide it and its listings, without telling it or ending its sessions", async () => {
    await createPlatformSettings({ features: { demoMode: true, showcaseLogins: true } });
    const admin = actorFromUser(await createAdminUser());
    const sample = await createPasswordUser({ role: "CLIENT", isDemo: true, isShowcase: true });
    const sampleId = toObjectId(sample.userId);
    const job = await createJob({ client: sampleId, isDemo: true });
    await signIn(sample.email);
    expect(await getViewer()).toMatchObject({ email: sample.email });
    expect((await searchJobs(null, parseJobSearchParams({}))).items.map((item) => item.id)).toContain(job._id.toHexString());

    const result = await changeUserStatus(admin, { userId: sample.userId, action: "SUSPEND", reason: "Hide this sample client" });

    expect(result).toMatchObject({ status: "SUSPENDED", listings: { jobsPaused: 1 }, isDemo: true });
    expect((await JobModel.findById(job._id).lean())?.status).toBe("PAUSED");
    expect((await searchJobs(null, parseJobSearchParams({}))).items).toEqual([]);
    expect(await NotificationModel.countDocuments({ user: sampleId })).toBe(0);
    const audit = await AuditLogModel.findOne({ action: "user.suspended", targetUser: sampleId }).lean();
    expect(audit?.metadata).toMatchObject({ reason: "Hide this sample client", targetIsDemo: true });
    // The session is left alone, but an account that is not ACTIVE counts as signed out (§12).
    expect(await sessionCount(sample.userId)).toBe(1);
    expect(await getViewer()).toBeNull();
  });

  it("bans a sample freelancer, withdrawing its proposals, and keeps every other change refused", async () => {
    const admin = await superAdmin();
    const sample = await createUser({ role: "FREELANCER", isDemo: true });
    const sampleId = sample._id.toHexString();
    const proposal = await createProposal({ freelancer: sample._id, isDemo: true });
    await JobModel.updateOne({ _id: proposal.job }, { $set: { proposalCount: 1 } });

    const result = await changeUserStatus(admin, { userId: sampleId, action: "BAN", reason: "Hide this sample freelancer" });

    expect(result).toMatchObject({ status: "BANNED", listings: { proposalsWithdrawn: 1 }, isDemo: true });
    expect((await ProposalModel.findById(proposal._id).lean())?.status).toBe("WITHDRAWN");
    expect((await JobModel.findById(proposal.job).lean())?.proposalCount).toBe(0);
    expect(await NotificationModel.countDocuments({ user: sample._id })).toBe(0);
    expect(await UserModel.findById(sampleId).lean()).toMatchObject({ status: "BANNED", isDemo: true, deletedAt: null });

    expect(await catchError(changeUserRole(admin, { userId: sampleId, role: "CLIENT", reason: "Testing" }))).toBeInstanceOf(DemoRestrictedError);
    expect(await catchError(signOutUserEverywhere(admin, sampleId, "Testing"))).toBeInstanceOf(DemoRestrictedError);
    expect((await UserModel.findById(sampleId).lean())?.role).toBe("FREELANCER");

    // Only sample clients and freelancers: any other sample account keeps the realm rule for status changes too.
    const sampleStaff = await createAdminUser({ isDemo: true });
    expect(
      await catchError(changeUserStatus(admin, { userId: sampleStaff._id.toHexString(), action: "SUSPEND", reason: "Testing" })),
    ).toBeInstanceOf(DemoRestrictedError);
    expect((await UserModel.findById(sampleStaff._id).lean())?.status).toBe("ACTIVE");
  });

  it("signs a person out everywhere with an audit entry", async () => {
    const admin = actorFromUser(await createAdminUser());
    const member = await createPasswordUser({ role: "FREELANCER" });
    await signIn(member.email);
    await signIn(member.email);
    expect(await sessionCount(member.userId)).toBe(2);

    await signOutUserEverywhere(admin, member.userId, "Reported a lost laptop");

    expect(await sessionCount(member.userId)).toBe(0);
    expect((await UserModel.findById(member.userId).lean())?.status).toBe("ACTIVE");
    const audit = await AuditLogModel.findOne({ action: "user.sessions_revoked" }).lean();
    expect(audit?.metadata).toMatchObject({ reason: "Reported a lost laptop" });
  });

  it("works through the action for a signed-in admin and revalidates the user pages", async () => {
    const admin = await createPasswordUser({ role: "ADMIN" });
    const member = await createUser({ role: "CLIENT" });
    await signIn(admin.email);

    const result = await changeUserStatusAction({ userId: member._id.toHexString(), action: "SUSPEND", reason: "Spam reports" });

    expect(result).toEqual({
      ok: true,
      data: { action: "SUSPEND", isDemo: false },
      message: "Account suspended. The person was signed out and their open jobs are paused.",
    });
    expect(getRevalidatedPaths()).toEqual(expect.arrayContaining(["/admin/users", `/admin/users/${member._id.toHexString()}`]));

    const sample = await createUser({ role: "FREELANCER", isDemo: true });
    const sampleResult = await changeUserStatusAction({ userId: sample._id.toHexString(), action: "BAN", reason: "Hide this sample" });
    expect(sampleResult).toMatchObject({
      ok: true,
      message: "Sample account banned. It no longer appears in the marketplace and its listings are closed.",
    });
  });
});

describe("the last super admin", () => {
  it("cannot lose the role or be suspended while they are the only active one", async () => {
    const actingUser = await createUser({ role: "SUPER_ADMIN", username: null });
    const acting = actorFromUser(actingUser);
    const other = await createUser({ role: "SUPER_ADMIN", username: null });
    const otherId = other._id.toHexString();

    // The acting super admin's own account was suspended meanwhile: the other one is now the last active super admin.
    await UserModel.updateOne({ _id: actingUser._id }, { $set: { status: "SUSPENDED" } });

    const demote = await catchError(changeUserRole(acting, { userId: otherId, role: "ADMIN", reason: "Reorganisation" }));
    expect(demote).toBeInstanceOf(ConflictError);
    expect((demote as ConflictError).message).toContain("at least one active super admin");
    const suspend = await catchError(changeUserStatus(acting, { userId: otherId, action: "SUSPEND", reason: "Testing" }));
    expect(suspend).toBeInstanceOf(ConflictError);
    expect((await UserModel.findById(otherId).lean())).toMatchObject({ role: "SUPER_ADMIN", status: "ACTIVE" });

    const detail = await getAdminUserDetail(acting, otherId);
    expect(detail.isLastSuperAdmin).toBe(true);
  });

  it("can be demoted once another super admin is active", async () => {
    const acting = await superAdmin();
    const other = await createUser({ role: "SUPER_ADMIN", username: null });
    const result = await changeUserRole(acting, { userId: other._id.toHexString(), role: "ADMIN", reason: "Moves to support" });
    expect(result.role).toBe("ADMIN");
    const audit = await AuditLogModel.findOne({ action: "user.role_changed" }).lean();
    expect(audit?.metadata).toMatchObject({ from: "SUPER_ADMIN", to: "ADMIN", reason: "Moves to support" });
  });
});

describe("role changes", () => {
  it("never changes your own role and refuses a no-op", async () => {
    const actingUser = await createUser({ role: "SUPER_ADMIN", username: null });
    const acting = actorFromUser(actingUser);
    const admin = await createAdminUser();
    expect(
      await catchError(changeUserRole(acting, { userId: actingUser._id.toHexString(), role: "ADMIN", reason: "Testing" })),
    ).toBeInstanceOf(ForbiddenError);
    expect(await catchError(changeUserRole(acting, { userId: admin._id.toHexString(), role: "ADMIN", reason: "Testing" }))).toBeInstanceOf(
      ConflictError,
    );
  });

  it("refuses to switch a member with marketplace activity, and signs out staff who lose access", async () => {
    const acting = await superAdmin();
    const client = await createUser({ role: "CLIENT" });
    await createJob({ client: client._id });
    expect(
      await catchError(changeUserRole(acting, { userId: client._id.toHexString(), role: "FREELANCER", reason: "Asked to switch" })),
    ).toBeInstanceOf(ConflictError);

    const staff = await createPasswordUser({ role: "ADMIN" });
    await signIn(staff.email);
    expect(await sessionCount(staff.userId)).toBe(1);
    await changeUserRole(acting, { userId: staff.userId, role: "CLIENT", reason: "Left the team" });
    expect(await sessionCount(staff.userId)).toBe(0);
    expect((await UserModel.findById(staff.userId).lean())?.role).toBe("CLIENT");
  });
});

describe("user list and detail", () => {
  it("searches, filters by role and status, and keeps demo accounts out by default", async () => {
    const admin = actorFromUser(await createAdminUser());
    const asha = await createUser({ role: "CLIENT", fullName: "Asha Verma", email: "asha.verma@forge.test" });
    await createUser({ role: "FREELANCER", fullName: "Ravi Kumar", status: "SUSPENDED" });
    await createUser({ role: "FREELANCER", fullName: "Asha Demo", isDemo: true });

    const search = await listAdminUsers(admin, parseAdminUserFilters({ q: "asha" }), PAGE);
    expect(search.items.map((user) => user.id)).toEqual([asha._id.toHexString()]);
    expect(search.items[0]?.membership.status).toBe("ACTIVE");

    const suspended = await listAdminUsers(admin, parseAdminUserFilters({ status: "SUSPENDED" }), PAGE);
    expect(suspended.items.map((user) => user.fullName)).toEqual(["Ravi Kumar"]);

    const demo = await listAdminUsers(admin, parseAdminUserFilters({ q: "asha", data: "demo" }), PAGE);
    expect(demo.items.map((user) => user.fullName)).toEqual(["Asha Demo"]);
    expect(demo.items[0]?.isDemo).toBe(true);

    const both = await listAdminUsers(admin, parseAdminUserFilters({ q: "asha", data: "all" }), PAGE);
    expect(both.total).toBe(2);
  });

  it("filters by stored membership", async () => {
    const admin = actorFromUser(await createAdminUser());
    const paid = await createUser({ role: "CLIENT" });
    const none = await createUser({ role: "FREELANCER", membership: "none" });
    const gifted = await createUser({ role: "FREELANCER", membership: "complimentary" });

    const ids = async (membership: string) =>
      (await listAdminUsers(admin, parseAdminUserFilters({ membership }), PAGE)).items.map((user) => user.id).sort();
    expect(await ids("active")).toEqual([paid._id.toHexString()]);
    expect(await ids("complimentary")).toEqual([gifted._id.toHexString()]);
    expect(await ids("none")).toEqual([none._id.toHexString()]);
  });

  it("shows the account, its counts and its status history", async () => {
    const admin = actorFromUser(await createAdminUser());
    const member = await createUser({ role: "CLIENT" });
    const id = member._id.toHexString();
    await createJob({ client: member._id });
    await changeUserStatus(admin, { userId: id, action: "SUSPEND", reason: "Spam reports" });
    await changeUserStatus(admin, { userId: id, action: "REACTIVATE", reason: "Appeal accepted" });

    const detail = await getAdminUserDetail(admin, id);
    expect(detail.counts.jobsPosted).toBe(1);
    expect(detail.hasMarketplaceActivity).toBe(true);
    expect(detail.statusHistory.map((item) => [item.title, item.reason])).toEqual([
      ["Reactivated", "Appeal accepted"],
      ["Suspended", "Spam reports"],
    ]);
    expect(detail.recentAudit.map((entry) => entry.action)).toEqual(["user.reactivated", "user.suspended"]);
    expect(detail.membership.status).toBe("ACTIVE");
  });
});
