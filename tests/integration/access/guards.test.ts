import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createAction } from "@/server/actions/_lib/action";
import { startSupportViewAction } from "@/server/actions/support-view";
import {
  getViewer,
  requireActor,
  requireApiViewer,
  requirePermission,
  requireRole,
  requireViewer,
  type MembershipRequirement,
} from "@/server/auth/viewer";
import {
  EmailNotVerifiedError,
  ForbiddenError,
  MembershipRequiredError,
  ReadOnlyError,
  UnauthenticatedError,
} from "@/server/errors";
import { createPlatformSettings, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { expectRedirect, setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, requestFrom, signIn } from "../auth/helpers";

/**
 * The Payment Shield's guards (docs/ARCHITECTURE.md §12, §18): every guard
 * and `createAction` against every membership state, the "exempt" option,
 * the documented check order and support views.
 */

setupTestDatabase();

const WITHOUT_ACCESS = ["none", "pending", "failed", "expired", "refunded", "revoked"] as const satisfies readonly MembershipFixture[];
const WITH_ACCESS = ["active", "complimentary"] as const satisfies readonly MembershipFixture[];

async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

/** The proxy's headers for a page request. */
function onPage(pathname: string, search = ""): void {
  setRequestHeaders({ "x-forge-pathname": pathname, "x-forge-search": search, "x-forwarded-for": "198.51.100.77" });
}

const memberOnlyAction = createAction({
  name: "proposals.tests_submit",
  schema: z.object({ note: z.string().min(1) }),
  roles: ["FREELANCER"],
  handler: async (input, { actor }) => ({ note: input.note, actorId: actor.id }),
});

const exemptAction = createAction({
  name: "profile.tests_update",
  schema: z.object({ note: z.string().min(1) }),
  membership: "exempt",
  handler: async (input) => input.note,
});

describe("guards for each membership state", () => {
  it.each(WITHOUT_ACCESS)("%s: pages redirect to /membership, actions and APIs answer 402", async (fixture) => {
    await signedIn({ role: "FREELANCER", membership: fixture });
    onPage("/dashboard/jobs", "?page=2");
    const membershipPage = `/membership?next=${encodeURIComponent("/dashboard/jobs?page=2")}`;

    expect(await expectRedirect(requireViewer(), "/membership")).toBe(membershipPage);
    expect(await expectRedirect(requireRole("FREELANCER"), "/membership")).toBe(membershipPage);
    expect(await expectRedirect(requireRole(["CLIENT", "FREELANCER"]), "/membership")).toBe(membershipPage);
    expect(await expectRedirect(requirePermission("proposal.create"), "/membership")).toBe(membershipPage);

    const actorError = await catchError(requireActor({ roles: ["FREELANCER"] }));
    expect(actorError).toBeInstanceOf(MembershipRequiredError);
    expect((actorError as MembershipRequiredError).status).toBe(402);
    expect(await catchError(requireApiViewer())).toBeInstanceOf(MembershipRequiredError);

    expect(await memberOnlyAction({ note: "Hello" })).toEqual({
      ok: false,
      error: { code: "MEMBERSHIP_REQUIRED", message: "An active FORGE membership is required for this. See the membership page for details." },
    });
  });

  it.each(WITHOUT_ACCESS)("%s: exempt pages, actions and APIs still work", async (fixture) => {
    const user = await signedIn({ role: "FREELANCER", membership: fixture });
    onPage("/dashboard/profile");
    expect((await requireViewer({ membership: "exempt" })).id).toBe(user.userId);
    expect((await requireRole("FREELANCER", { membership: "exempt" })).membership.hasAccess).toBe(false);
    expect((await requirePermission("profile.manage_own", { membership: "exempt" })).id).toBe(user.userId);
    expect((await requireActor({ membership: "exempt" })).id).toBe(user.userId);
    expect((await requireApiViewer({ membership: "exempt" })).id).toBe(user.userId);
    expect(await exemptAction({ note: "Hello" })).toEqual({ ok: true, data: "Hello" });
  });

  it.each(WITH_ACCESS)("%s: every guard lets the member in", async (fixture) => {
    const user = await signedIn({ role: "FREELANCER", membership: fixture });
    onPage("/dashboard/jobs");
    expect((await requireViewer()).membership).toMatchObject({ status: "ACTIVE", hasAccess: true });
    expect((await requireRole("FREELANCER")).id).toBe(user.userId);
    expect((await requirePermission("proposal.create")).id).toBe(user.userId);
    expect((await requireActor({ roles: ["FREELANCER"] })).id).toBe(user.userId);
    expect((await requireApiViewer()).id).toBe(user.userId);
    expect(await memberOnlyAction({ note: "Hello" })).toEqual({ ok: true, data: { note: "Hello", actorId: user.userId } });
  });

  it.each(["ADMIN", "SUPER_ADMIN"] as const)("%s: staff need no membership", async (role) => {
    const admin = await signedIn({ role });
    onPage("/admin/users");
    expect((await requireViewer()).membership).toMatchObject({ status: "STAFF", hasAccess: true });
    expect((await requirePermission("admin.users.read")).id).toBe(admin.userId);
    expect((await requireActor({ permission: "admin.users.read" })).id).toBe(admin.userId);
    expect((await requireApiViewer({ permission: "admin.users.read" })).id).toBe(admin.userId);
  });

  it("lets a showcase demo account in as DEMO, without any subscription", async () => {
    await createPlatformSettings({ features: { showcaseLogins: true } });
    const showcase = await signedIn({ role: "CLIENT", isDemo: true, isShowcase: true });
    onPage("/client/jobs");
    expect((await requireRole("CLIENT")).membership).toMatchObject({ status: "DEMO", hasAccess: true, subscriptionId: null });
    expect((await requireActor({ roles: ["CLIENT"] })).id).toBe(showcase.userId);
  });
});

describe("the membership option", () => {
  // Anything other than the exact string "exempt" (a typo, a value built at
  // runtime, a cast) must leave the shield on.
  const notExempt = ["none", "EXEMPT", "exempt ", "", "optional", "skip"] as const;

  it.each(notExempt)("treats %j as required", async (value) => {
    await signedIn({ role: "CLIENT", membership: "none" });
    onPage("/client/jobs");
    const requirement = value as unknown as MembershipRequirement;
    await expectRedirect(requireViewer({ membership: requirement }), "/membership");
    await expectRedirect(requireRole("CLIENT", { membership: requirement }), "/membership");
    await expectRedirect(requirePermission("job.create", { membership: requirement }), "/membership");
    expect(await catchError(requireActor({ membership: requirement }))).toBeInstanceOf(MembershipRequiredError);
    expect(await catchError(requireApiViewer({ membership: requirement }))).toBeInstanceOf(MembershipRequiredError);
    const action = createAction({ name: "jobs.tests_create", schema: z.object({}), membership: requirement, handler: async () => "created" });
    expect(await action({})).toMatchObject({ ok: false, error: { code: "MEMBERSHIP_REQUIRED" } });
  });

  it("treats a missing or null option as required", async () => {
    await signedIn({ role: "CLIENT", membership: "none" });
    onPage("/client/jobs");
    const requirement = null as unknown as MembershipRequirement;
    await expectRedirect(requireViewer({ membership: requirement }), "/membership");
    await expectRedirect(requireViewer({}), "/membership");
    expect(await catchError(requireActor({ membership: requirement }))).toBeInstanceOf(MembershipRequiredError);
    expect(await catchError(requireActor({ membership: undefined }))).toBeInstanceOf(MembershipRequiredError);
  });
});

describe("check order", () => {
  it("requireActor: signed out, support view, onboarding, role, permission, membership, then email", async () => {
    expect(await catchError(requireActor({ roles: ["CLIENT"] }))).toBeInstanceOf(UnauthenticatedError);

    await signedIn({ role: "FREELANCER", membership: "none", emailVerified: false });
    // Role before membership: the wrong role is a 403, not a sales pitch.
    expect(await catchError(requireActor({ roles: ["CLIENT"] }))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(requireActor({ permission: "job.create" }))).toBeInstanceOf(ForbiddenError);
    // Membership before email verification.
    expect(await catchError(requireActor({ requireVerifiedEmail: true }))).toBeInstanceOf(MembershipRequiredError);
    expect(await catchError(requireActor({ requireVerifiedEmail: true, membership: "exempt" }))).toBeInstanceOf(
      EmailNotVerifiedError,
    );
  });

  it("requireActor: onboarding comes before membership", async () => {
    await signedIn({ role: "FREELANCER", membership: "none", onboardingCompleted: false });
    const error = await catchError(requireActor());
    expect(error).toBeInstanceOf(ForbiddenError);
    expect((error as ForbiddenError).message).toBe("Finish setting up your account first.");
    expect(await catchError(requireActor({ allowIncompleteOnboarding: true }))).toBeInstanceOf(MembershipRequiredError);
  });

  it("page guards: login, onboarding, role, then membership", async () => {
    onPage("/client/jobs");
    await expectRedirect(requireRole("CLIENT"), "/login?next=");

    await signedIn({ role: "FREELANCER", membership: "none", onboardingCompleted: false });
    onPage("/dashboard/jobs");
    await expectRedirect(requireRole("FREELANCER"), "/onboarding");
    await expectRedirect(requireViewer({ allowIncompleteOnboarding: true }), "/membership");
  });

  it("page guards: the wrong role goes to /unauthorized before any membership check", async () => {
    await signedIn({ role: "FREELANCER", membership: "none" });
    onPage("/client/jobs");
    await expectRedirect(requireRole("CLIENT"), "/unauthorized");
    await expectRedirect(requirePermission("job.create"), "/unauthorized");
    await expectRedirect(requirePermission("admin.access"), "/unauthorized");
  });

  it("requireApiViewer: 401, then 403 for onboarding, role and permission, then 402", async () => {
    expect(await catchError(requireApiViewer())).toBeInstanceOf(UnauthenticatedError);
    await signedIn({ role: "CLIENT", membership: "none", onboardingCompleted: false });
    expect(await catchError(requireApiViewer())).toBeInstanceOf(ForbiddenError);
    expect(await catchError(requireApiViewer({ allowIncompleteOnboarding: true, roles: ["FREELANCER"] }))).toBeInstanceOf(
      ForbiddenError,
    );
    expect(await catchError(requireApiViewer({ allowIncompleteOnboarding: true, permission: "proposal.create" }))).toBeInstanceOf(
      ForbiddenError,
    );
    expect(await catchError(requireApiViewer({ allowIncompleteOnboarding: true }))).toBeInstanceOf(MembershipRequiredError);
  });

  it("createAction validates the input before checking anything else", async () => {
    await signedIn({ role: "FREELANCER", membership: "none" });
    expect(await memberOnlyAction({ note: "" })).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    expect(await memberOnlyAction({ note: "Hello" })).toMatchObject({ ok: false, error: { code: "MEMBERSHIP_REQUIRED" } });
  });
});

describe("support view of an account without membership", () => {
  async function viewingUnpaidClient() {
    const target = await createPasswordUser({ role: "CLIENT", membership: "expired", fullName: "Saanvi Gupta" });
    const admin = await createPasswordUser({ role: "ADMIN", fullName: "Arjun Pillai" });
    await signIn(admin.email);
    requestFrom("198.51.100.50");
    const started = await startSupportViewAction({ userId: target.userId, reason: "Customer cannot see their jobs." });
    expect(started).toMatchObject({ ok: true });
    return { target, admin };
  }

  it("shows what the user sees: the member-only pages send to /membership and APIs answer 402", async () => {
    const { target } = await viewingUnpaidClient();
    const viewer = await getViewer();
    expect(viewer?.id).toBe(target.userId);
    expect(viewer?.membership).toMatchObject({ status: "EXPIRED", hasAccess: false });
    onPage("/client/jobs");
    await expectRedirect(requireRole("CLIENT"), "/membership");
    expect(await catchError(requireApiViewer())).toBeInstanceOf(MembershipRequiredError);
    // The staff member's own access never leaks into the viewed account.
    expect((await requireRole("CLIENT", { membership: "exempt" })).membership.status).toBe("EXPIRED");
  });

  it("refuses every mutation as read-only before looking at membership", async () => {
    await viewingUnpaidClient();
    expect(await catchError(requireActor())).toBeInstanceOf(ReadOnlyError);
    expect(await catchError(requireActor({ membership: "exempt" }))).toBeInstanceOf(ReadOnlyError);
    expect(await exemptAction({ note: "Hello" })).toMatchObject({ ok: false, error: { code: "READ_ONLY" } });
    expect(await memberOnlyAction({ note: "Hello" })).toMatchObject({ ok: false, error: { code: "READ_ONLY" } });
  });
});
