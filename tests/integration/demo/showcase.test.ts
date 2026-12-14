import { createHmac } from "node:crypto";
import mongoose from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { env, resetEnvCache } from "@/lib/env";
import { GET as getNotificationSummary } from "@/app/api/notifications/summary/route";
import { ShowcaseLoginPanel } from "@/components/demo/showcase-login-panel";
import { repairShowcaseAccountsAction, signInAsShowcaseAction, signOutShowcaseAccountsAction } from "@/server/actions/demo";
import { markAllNotificationsReadAction } from "@/server/actions/notifications";
import { getAuth } from "@/server/auth/auth";
import { getViewer, requireViewer } from "@/server/auth/viewer";
import { getMembership } from "@/server/billing/entitlements";
import { AuditLogModel } from "@/server/models/audit-log";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { ConversationModel } from "@/server/models/conversation";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel } from "@/server/models/job";
import { MilestoneModel } from "@/server/models/milestone";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ProposalModel } from "@/server/models/proposal";
import { ReviewModel } from "@/server/models/review";
import { UserModel } from "@/server/models/user";
import { getFreelancerEarningsSummary } from "@/server/services/billing/earnings";
import { getProfileChecklist } from "@/server/services/profile/completion";
import { resetDemoData, seedDemoData, verifyDemoData } from "@/server/seed";
import { createShowcaseAccounts, showcasePassword, showcasePasswordSource, type ShowcaseAccount } from "@/server/seed/showcase";
import { getPlatformSettings, updatePlatformSettings } from "@/server/services/settings";
import { actorFromUser, createPlatformSettings } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { expectRedirect, getCookieStore, setCookies } from "../../helpers/next";
import { createPasswordUser, requestFrom, signIn } from "../auth/helpers";
import { insertTaxonomy, SMALL_SEED, TEST_ANCHOR } from "./helpers";

setupTestDatabase();

/** A test-only fixture, never a real password. */
const OVERRIDE_PASSWORD = "showcase-fixture-password-0001";
const FREELANCER_EMAIL = "showcase.freelancer@demo.forge.invalid";
const CLIENT_EMAIL = "showcase.client@demo.forge.invalid";
const EMAILS: Record<ShowcaseAccount, string> = { FREELANCER: FREELANCER_EMAIL, CLIENT: CLIENT_EMAIL };

function overridePassword(value: string | undefined): void {
  vi.stubEnv("DEMO_SHOWCASE_PASSWORD", value);
  resetEnvCache();
}

function database(): mongoose.mongo.Db {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  return db;
}

async function showcaseUser(account: ShowcaseAccount) {
  const user = await UserModel.findOne({ email: EMAILS[account] }).lean();
  if (!user) throw new Error(`showcase ${account} missing`);
  return user;
}

async function sessionCount(userId: string): Promise<number> {
  const context = await (await getAuth()).$context;
  return (await context.internalAdapter.listSessions(userId)).length;
}

async function credentialAccounts(userIds: mongoose.Types.ObjectId[]): Promise<number> {
  return database()
    .collection("accounts")
    .countDocuments({ userId: { $in: [...userIds, ...userIds.map((id) => id.toHexString())] } });
}

/** Whether the stored credential of a showcase account accepts `password`. */
async function credentialAccepts(account: ShowcaseAccount, password: string): Promise<boolean> {
  const user = await showcaseUser(account);
  const context = await (await getAuth()).$context;
  const userId = user._id.toHexString();
  const credential = (await context.internalAdapter.findAccounts(userId)).find((entry) => entry.providerId === "credential");
  if (!credential?.password) return false;
  return context.password.verify({ hash: credential.password, password });
}

/** The showcase accounts without the rest of a seed (enough for sign-in and session rules). */
async function showcaseAccountsOnly(): Promise<void> {
  await createShowcaseAccounts("demo-test-showcase-batch");
}

async function superAdmin() {
  const admin = await createPasswordUser({ role: "SUPER_ADMIN" });
  await signIn(admin.email);
  const doc = await UserModel.findById(admin.userId).orFail();
  return { ...admin, actor: actorFromUser(doc) };
}

beforeEach(async () => {
  await insertTaxonomy();
});

describe("the sample password", () => {
  it("is derived per account from BETTER_AUTH_SECRET (HMAC-SHA256 over a fixed label, base64url) unless DEMO_SHOWCASE_PASSWORD is set", () => {
    overridePassword(undefined);
    const secret = env().BETTER_AUTH_SECRET;
    for (const account of ["FREELANCER", "CLIENT"] as const) {
      const expected = createHmac("sha256", secret).update(`forge:showcase-password:v1:${account}`).digest("base64url");
      expect(showcasePassword(account)).toBe(expected);
      expect(showcasePassword(account)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
    expect(showcasePassword("FREELANCER")).not.toBe(showcasePassword("CLIENT"));
    expect(showcasePasswordSource()).toBe("DERIVED");

    vi.stubEnv("BETTER_AUTH_SECRET", "another-fixture-secret-for-this-test-only-0002");
    resetEnvCache();
    expect(showcasePassword("FREELANCER")).not.toBe(createHmac("sha256", secret).update("forge:showcase-password:v1:FREELANCER").digest("base64url"));

    overridePassword(OVERRIDE_PASSWORD);
    expect(showcasePassword("FREELANCER")).toBe(OVERRIDE_PASSWORD);
    expect(showcasePassword("CLIENT")).toBe(OVERRIDE_PASSWORD);
    expect(showcasePasswordSource()).toBe("OVERRIDE");
  });
});

describe("showcase accounts", () => {
  it("are created by every initial seed as labelled demo members with a credential for the derived password, stored only as a hash", async () => {
    overridePassword(undefined);
    const report = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    expect(report.showcase).toEqual({ freelancerEmail: FREELANCER_EMAIL, clientEmail: CLIENT_EMAIL });
    expect(report.counts.users).toBe(SMALL_SEED.freelancers + SMALL_SEED.clients);

    const accounts = await UserModel.find({ isShowcase: true }).sort({ email: 1 }).lean();
    expect(accounts.map((user) => [user.email, user.role])).toEqual([
      [CLIENT_EMAIL, "CLIENT"],
      [FREELANCER_EMAIL, "FREELANCER"],
    ]);
    for (const user of accounts) {
      expect(user).toMatchObject({ isDemo: true, demoBatchId: report.batchId, emailVerified: true, status: "ACTIVE", avatar: null });
      expect(user.onboarding?.completedAt).toBeInstanceOf(Date);
    }
    expect(await credentialAccounts(accounts.map((user) => user._id))).toBe(2);
    expect(await credentialAccepts("FREELANCER", showcasePassword("FREELANCER"))).toBe(true);
    expect(await credentialAccepts("CLIENT", showcasePassword("CLIENT"))).toBe(true);

    // The plain password is stored nowhere: not on the users, their credentials, the batch or the audit log.
    const stored = JSON.stringify([
      accounts,
      await database().collection("accounts").find({}).toArray(),
      await AuditLogModel.find({}).lean(),
      report,
    ]);
    for (const account of ["FREELANCER", "CLIENT"] as const) expect(stored).not.toContain(showcasePassword(account));

    const freelancer = accounts.find((user) => user.role === "FREELANCER");
    const client = accounts.find((user) => user.role === "CLIENT");
    if (!freelancer || !client) throw new Error("showcase accounts missing");
    expect(await FreelancerProfileModel.exists({ user: freelancer._id, isDemo: true })).not.toBeNull();
    expect(await ClientProfileModel.exists({ user: client._id, isDemo: true })).not.toBeNull();
    expect(await JobModel.countDocuments({ client: client._id, isDemo: true })).toBeGreaterThan(0);
    expect(await ContractModel.countDocuments({ freelancer: freelancer._id, isDemo: true })).toBeGreaterThan(0);

    const integrity = await verifyDemoData();
    expect(integrity.checks.filter((check) => !check.passed)).toEqual([]);
  });

  it("hold every state a visitor should see, on demo memberships", async () => {
    await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    const freelancer = await showcaseUser("FREELANCER");
    const client = await showcaseUser("CLIENT");
    const freelancerId = freelancer._id.toHexString();
    const clientId = client._id.toHexString();

    for (const user of [freelancer, client]) {
      const membership = await getMembership({ id: user._id.toHexString(), role: user.role ?? null, isDemo: true });
      expect(membership.status).toBe("DEMO");
    }

    // Freelancer: a complete profile (photos are never generated for demo accounts) and a portfolio.
    const checklist = await getProfileChecklist(freelancerId);
    expect(checklist.items.filter((item) => !item.done).map((item) => item.key)).toEqual(["avatar"]);
    expect(await PortfolioProjectModel.countDocuments({ freelancer: freelancer._id })).toBeGreaterThanOrEqual(3);
    // Proposals in every status, and an offer to answer.
    const proposalStatuses = await ProposalModel.distinct("status", { freelancer: freelancer._id });
    expect([...proposalStatuses].sort()).toEqual(["ACCEPTED", "REJECTED", "SHORTLISTED", "SUBMITTED", "WITHDRAWN"]);
    expect(await ContractModel.countDocuments({ freelancer: freelancer._id, status: "PENDING_ACCEPTANCE" })).toBe(1);
    // Active contracts with milestones at different stages.
    const active = await ContractModel.find({ freelancer: freelancer._id, status: "ACTIVE" }).select({ _id: 1 }).lean();
    expect(active.length).toBeGreaterThanOrEqual(3);
    const stages = await MilestoneModel.distinct("status", { contract: { $in: active.map((contract) => contract._id) } });
    expect(stages).toEqual(expect.arrayContaining(["APPROVED", "SUBMITTED", "CHANGES_REQUESTED", "IN_PROGRESS"]));
    // Completed, reviewed work and simulated earnings.
    const completed = await ContractModel.find({ freelancer: freelancer._id, status: "COMPLETED" }).select({ _id: 1 }).lean();
    expect(completed.length).toBeGreaterThanOrEqual(2);
    expect(await ReviewModel.countDocuments({ contract: { $in: completed.map((contract) => contract._id) }, reviewee: freelancer._id })).toBeGreaterThanOrEqual(2);
    const earnings = await getFreelancerEarningsSummary(freelancerId);
    expect(earnings).toMatchObject({ isDemo: true, paidOnPlatform: 0 });
    expect(earnings.confirmedOffPlatform).toBeGreaterThan(0);
    expect(earnings.inReview).toBeGreaterThan(0);

    // Client: open jobs with proposals to review and a shortlist.
    const openJobs = await JobModel.find({ client: client._id, status: "OPEN" }).select({ _id: 1, proposalCount: 1 }).lean();
    expect(openJobs.length).toBeGreaterThanOrEqual(2);
    for (const job of openJobs) expect(job.proposalCount).toBeGreaterThan(0);
    expect(await ProposalModel.countDocuments({ job: { $in: openJobs.map((job) => job._id) }, status: "SHORTLISTED" })).toBeGreaterThanOrEqual(3);
    // Active contracts with submitted milestones to approve, and completed, reviewed contracts.
    const clientActive = await ContractModel.find({ client: client._id, status: "ACTIVE" }).select({ _id: 1 }).lean();
    expect(await MilestoneModel.countDocuments({ contract: { $in: clientActive.map((contract) => contract._id) }, status: "SUBMITTED" })).toBeGreaterThanOrEqual(2);
    const clientCompleted = await ContractModel.find({ client: client._id, status: "COMPLETED" }).select({ _id: 1 }).lean();
    expect(await ReviewModel.countDocuments({ contract: { $in: clientCompleted.map((contract) => contract._id) } })).toBeGreaterThanOrEqual(2);

    // Both have conversations, some of them ending with messages they have not read.
    for (const [user, id] of [
      [freelancer, freelancerId],
      [client, clientId],
    ] as const) {
      const conversations = await ConversationModel.find({ participants: user._id }).lean();
      expect(conversations.length, id).toBeGreaterThanOrEqual(3);
      const unread = conversations.filter((conversation) => conversation.unread.some((entry) => entry.user.equals(user._id) && entry.count > 0));
      expect(unread.length, id).toBeGreaterThanOrEqual(2);
    }

    const integrity = await verifyDemoData();
    expect(integrity.checks.filter((check) => !check.passed)).toEqual([]);
  });

  it("use DEMO_SHOWCASE_PASSWORD instead when it is set", async () => {
    overridePassword(OVERRIDE_PASSWORD);
    await showcaseAccountsOnly();
    expect(await credentialAccepts("FREELANCER", OVERRIDE_PASSWORD)).toBe(true);
    expect(await credentialAccepts("CLIENT", OVERRIDE_PASSWORD)).toBe(true);
  });

  it("can sign in only while showcase sign-in is on, and never send the password to the browser", async () => {
    overridePassword(undefined);
    await showcaseAccountsOnly();
    const freelancer = await showcaseUser("FREELANCER");
    const client = await showcaseUser("CLIENT");

    requestFrom("198.51.100.70");
    await createPlatformSettings({ features: { showcaseLogins: false } });
    expect(await signInAsShowcaseAction({ account: "FREELANCER" })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await ShowcaseLoginPanel()).toBeNull();
    expect(await sessionCount(freelancer._id.toHexString())).toBe(0);

    await createPlatformSettings({ features: { showcaseLogins: true } });
    const panel = await ShowcaseLoginPanel();
    expect(panel).not.toBeNull();
    expect(JSON.stringify(panel)).not.toContain(showcasePassword("FREELANCER"));
    const signedIn = await signInAsShowcaseAction({ account: "FREELANCER" });
    expect(signedIn).toEqual({ ok: true, data: { redirectTo: "/dashboard" } });
    expect(JSON.stringify(signedIn)).not.toContain(showcasePassword("FREELANCER"));
    expect(await signInAsShowcaseAction({ account: "CLIENT" })).toEqual({ ok: true, data: { redirectTo: "/client/dashboard" } });
    expect(await sessionCount(freelancer._id.toHexString())).toBe(1);
    expect(await sessionCount(client._id.toHexString())).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: "demo.showcase_sign_in" })).toBe(2);
    expect(await signInAsShowcaseAction({ account: "SOMEONE" as "CLIENT" })).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
  });

  it("repair their own credential when the sample password changed since they were created", async () => {
    overridePassword(OVERRIDE_PASSWORD);
    await showcaseAccountsOnly();
    await createPlatformSettings({ features: { showcaseLogins: true } });

    // The override is removed (or BETTER_AUTH_SECRET changes): the derived password no longer matches the stored hash.
    overridePassword(undefined);
    expect(await credentialAccepts("CLIENT", showcasePassword("CLIENT"))).toBe(false);
    requestFrom("198.51.100.72");
    expect(await signInAsShowcaseAction({ account: "CLIENT" })).toEqual({ ok: true, data: { redirectTo: "/client/dashboard" } });
    expect(await credentialAccepts("CLIENT", showcasePassword("CLIENT"))).toBe(true);
    expect(await credentialAccepts("CLIENT", OVERRIDE_PASSWORD)).toBe(false);
    // Only the account that signed in was repaired.
    expect(await credentialAccepts("FREELANCER", OVERRIDE_PASSWORD)).toBe(true);
    const repairs = await AuditLogModel.find({ action: "demo.showcase_repaired" }).lean();
    expect(repairs.map((entry) => entry.metadata)).toEqual([{ repaired: ["CLIENT"], unchanged: [], missing: [], reason: "sign_in" }]);
  });

  it("are repaired from the admin page by a super admin only, with an audit entry", async () => {
    overridePassword(OVERRIDE_PASSWORD);
    await showcaseAccountsOnly();
    overridePassword(undefined);

    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);
    requestFrom("198.51.100.73");
    expect(await repairShowcaseAccountsAction({})).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await credentialAccepts("FREELANCER", showcasePassword("FREELANCER"))).toBe(false);

    const owner = await superAdmin();
    requestFrom("198.51.100.74");
    expect(await repairShowcaseAccountsAction({})).toEqual({
      ok: true,
      data: { repaired: ["FREELANCER", "CLIENT"], unchanged: [], missing: [] },
      message: "Sample sign-in repaired for 2 accounts.",
    });
    for (const account of ["FREELANCER", "CLIENT"] as const) expect(await credentialAccepts(account, showcasePassword(account))).toBe(true);
    expect(await repairShowcaseAccountsAction({})).toMatchObject({
      ok: true,
      data: { repaired: [], unchanged: ["FREELANCER", "CLIENT"], missing: [] },
      message: "Sample sign-in already works. Nothing needed repairing.",
    });
    const entries = await AuditLogModel.find({ action: "demo.showcase_repaired" }).sort({ createdAt: 1, _id: 1 }).lean();
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ actorRole: "SUPER_ADMIN", metadata: { repaired: ["FREELANCER", "CLIENT"], reason: "admin" } });
    expect(entries[0]?.actor?.toString()).toBe(owner.userId);
  });

  it("are signed out everywhere in the same request that turns sample sign-in off, with the count in the audit log", async () => {
    overridePassword(undefined);
    await showcaseAccountsOnly();
    await createPlatformSettings({ features: { showcaseLogins: true } });
    requestFrom("198.51.100.75");
    expect(await signInAsShowcaseAction({ account: "FREELANCER" })).toMatchObject({ ok: true });
    expect(await signInAsShowcaseAction({ account: "FREELANCER" })).toMatchObject({ ok: true });
    expect(await signInAsShowcaseAction({ account: "CLIENT" })).toMatchObject({ ok: true });
    const member = await createPasswordUser({ role: "CLIENT" });
    await signIn(member.email);
    const owner = await superAdmin();
    const freelancer = (await showcaseUser("FREELANCER"))._id.toHexString();
    const client = (await showcaseUser("CLIENT"))._id.toHexString();
    expect(await sessionCount(freelancer)).toBe(2);

    const { version } = await getPlatformSettings();
    const off = await updatePlatformSettings(owner.actor, { features: { showcaseLogins: false } }, version);
    expect(off.features.showcaseLogins).toBe(false);
    expect(await sessionCount(freelancer)).toBe(0);
    expect(await sessionCount(client)).toBe(0);
    expect(await sessionCount(member.userId)).toBe(1);
    expect(await sessionCount(owner.userId)).toBe(1);
    const entries = await AuditLogModel.find({ action: "demo.showcase_signed_out" }).lean();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ targetType: "demo_data", metadata: { sessions: 3, reason: "showcase_logins_off", version: off.version } });
    expect(entries[0]?.actor?.toString()).toBe(owner.userId);

    // Turning it on again signs nobody out.
    await updatePlatformSettings(owner.actor, { features: { showcaseLogins: true } }, off.version);
    expect(await AuditLogModel.countDocuments({ action: "demo.showcase_signed_out" })).toBe(1);
  });

  it("count as signed out on pages, actions and route handlers while sample sign-in is off, whatever the cookie cache says", async () => {
    overridePassword(undefined);
    await showcaseAccountsOnly();
    await createPlatformSettings({ features: { showcaseLogins: true } });
    requestFrom("198.51.100.76");
    // The session cookie and its 5-minute cookie cache, as the showcase sign-in gives the browser.
    await signIn(FREELANCER_EMAIL, showcasePassword("FREELANCER"));
    expect([...getCookieStore()].map(([name]) => name)).toEqual(expect.arrayContaining(["forge.session_token", "forge.session_data"]));
    expect(await getViewer()).toMatchObject({ email: FREELANCER_EMAIL, role: "FREELANCER" });
    expect((await getNotificationSummary()).status).toBe(200);

    // Switched off behind the settings service's back: the session (and its cookie cache) still exist.
    await createPlatformSettings({ features: { showcaseLogins: false } });
    const freelancer = (await showcaseUser("FREELANCER"))._id.toHexString();
    expect(await sessionCount(freelancer)).toBe(1);
    expect(await getViewer()).toBeNull();
    await expectRedirect(requireViewer(), "/login");
    expect(await markAllNotificationsReadAction({})).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect((await getNotificationSummary()).status).toBe(401);

    // Real accounts are not affected.
    const member = await createPasswordUser({ role: "FREELANCER" });
    setCookies({});
    await signIn(member.email);
    expect(await getViewer()).toMatchObject({ email: member.email });
  });

  it("are signed out from the admin page by a super admin only, with an audit entry", async () => {
    overridePassword(undefined);
    await showcaseAccountsOnly();
    await createPlatformSettings({ features: { showcaseLogins: true } });
    requestFrom("198.51.100.77");
    expect(await signInAsShowcaseAction({ account: "CLIENT" })).toMatchObject({ ok: true });
    const client = (await showcaseUser("CLIENT"))._id.toHexString();

    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);
    expect(await signOutShowcaseAccountsAction({})).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await sessionCount(client)).toBe(1);

    const owner = await superAdmin();
    expect(await signOutShowcaseAccountsAction({})).toEqual({ ok: true, data: { sessions: 1 }, message: "Sample accounts signed out. 1 session ended." });
    expect(await sessionCount(client)).toBe(0);
    expect(await signOutShowcaseAccountsAction({})).toMatchObject({ ok: true, data: { sessions: 0 }, message: "No sample account was signed in." });
    const entries = await AuditLogModel.find({ action: "demo.showcase_signed_out" }).sort({ createdAt: 1, _id: 1 }).lean();
    expect(entries.map((entry) => entry.metadata)).toEqual([
      { sessions: 1, reason: "admin" },
      { sessions: 0, reason: "admin" },
    ]);
    expect(entries[0]?.actor?.toString()).toBe(owner.userId);
    // Sample sign-in itself stays on.
    expect((await getPlatformSettings()).features.showcaseLogins).toBe(true);
  });

  it("are removed by a reset together with their sessions and logins, and come back with the next seed", async () => {
    overridePassword(undefined);
    await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    await createPlatformSettings({ features: { showcaseLogins: true } });
    requestFrom("198.51.100.71");
    expect(await signInAsShowcaseAction({ account: "FREELANCER" })).toMatchObject({ ok: true });
    const ids = (await UserModel.find({ isShowcase: true }).select({ _id: 1 }).lean()).map((user) => user._id);

    const report = await resetDemoData({ confirm: true });
    expect(report.counts.sessions).toBe(1);
    expect(report.counts.accounts).toBe(2);
    expect(await UserModel.countDocuments({ isShowcase: true })).toBe(0);
    expect(await credentialAccounts(ids)).toBe(0);

    const again = await seedDemoData({ ...SMALL_SEED, anchorDate: TEST_ANCHOR });
    expect(again.showcase).not.toBeNull();
  });
});
