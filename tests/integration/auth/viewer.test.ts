import { describe, expect, it } from "vitest";
import {
  getViewer,
  requireActor,
  requireApiViewer,
  requirePermission,
  requireRole,
  requireViewer,
} from "@/server/auth/viewer";
import { NO_MEMBERSHIP } from "@/server/billing/entitlements";
import {
  EmailNotVerifiedError,
  ForbiddenError,
  MembershipRequiredError,
  UnauthenticatedError,
} from "@/server/errors";
import { UserModel } from "@/server/models/user";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { expectRedirect, setRequestHeaders } from "../../helpers/next";
import { daysFromNow } from "../../factories";
import { createPasswordUser, grantMembership, signIn } from "./helpers";

setupTestDatabase();

async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

describe("getViewer", () => {
  it("is null without a session", async () => {
    expect(await getViewer()).toBeNull();
  });

  it("describes the signed-in user without private fields", async () => {
    const user = await signedIn({ role: "FREELANCER", fullName: "Rohan Das", membership: "none" });
    const viewer = await getViewer();
    expect(viewer).toEqual({
      id: user.userId,
      role: "FREELANCER",
      fullName: "Rohan Das",
      username: user.username,
      email: user.email,
      emailVerified: true,
      emailVerificationAvailable: true,
      avatarUrl: null,
      status: "ACTIVE",
      isDemo: false,
      onboardingComplete: true,
      onboardingStep: 10,
      membership: NO_MEMBERSHIP,
      supportView: null,
    });
  });

  it("reports the membership computed from the database", async () => {
    const user = await signedIn({ role: "CLIENT", membership: "none" });
    const periodEnd = daysFromNow(10);
    const subscription = await grantMembership(user.userId, { currentPeriodEnd: periodEnd });
    expect((await getViewer())?.membership).toEqual({
      status: "ACTIVE",
      hasAccess: true,
      plan: "MONTHLY",
      source: "PAYMENT",
      subscriptionId: subscription._id.toHexString(),
      periodEnd: periodEnd.toISOString(),
      cancelAtPeriodEnd: false,
      renewalDueSoon: false,
      pendingTransactionId: null,
    });
  });

  it("records activity at most every five minutes", async () => {
    const user = await signedIn();
    await getViewer();
    const first = (await UserModel.findById(user.userId).lean())?.lastActiveAt;
    expect(first).toBeInstanceOf(Date);
    await getViewer();
    const second = (await UserModel.findById(user.userId).lean())?.lastActiveAt;
    expect(second?.getTime()).toBe(first?.getTime());
  });

  it("treats deleted accounts as signed out", async () => {
    const user = await signedIn();
    await UserModel.updateOne({ _id: user.userId }, { $set: { deletedAt: new Date() } });
    expect(await getViewer()).toBeNull();
  });
});

describe("page guards", () => {
  it("sends signed-out visitors to the login page with the current path", async () => {
    setRequestHeaders({ "x-forge-pathname": "/client/jobs", "x-forge-search": "?status=open" });
    const target = await expectRedirect(requireViewer(), "/login");
    expect(target).toBe(`/login?next=${encodeURIComponent("/client/jobs?status=open")}`);
  });

  it("sends users who have not finished onboarding to /onboarding", async () => {
    await signedIn({ role: null });
    await expectRedirect(requireViewer(), "/onboarding");
    await expectRedirect(requireViewer({ allowIncompleteOnboarding: true }), "/membership");
    expect((await requireViewer({ allowIncompleteOnboarding: true, membership: "exempt" })).onboardingComplete).toBe(false);
  });

  it("sends clients and freelancers without membership to /membership unless the page is exempt", async () => {
    const user = await signedIn({ role: "FREELANCER", membership: "none" });
    setRequestHeaders({ "x-forge-pathname": "/dashboard/jobs", "x-forge-search": "?page=2" });
    expect(await expectRedirect(requireViewer(), "/membership")).toBe(`/membership?next=${encodeURIComponent("/dashboard/jobs?page=2")}`);
    await expectRedirect(requireRole("FREELANCER"), "/membership");
    // The role is checked first: the wrong area is unauthorized, not a sales page.
    await expectRedirect(requireRole("CLIENT"), "/unauthorized");
    expect((await requireRole("FREELANCER", { membership: "exempt" })).membership.status).toBe("NONE");

    await grantMembership(user.userId);
    expect((await requireViewer()).membership.hasAccess).toBe(true);
    expect((await requireRole("FREELANCER")).role).toBe("FREELANCER");
  });

  it("sends the wrong role to /unauthorized", async () => {
    await signedIn({ role: "FREELANCER" });
    await expectRedirect(requireRole("CLIENT"), "/unauthorized");
    await expectRedirect(requirePermission("admin.access"), "/unauthorized");
    expect((await requireRole(["CLIENT", "FREELANCER"])).role).toBe("FREELANCER");
  });

  it("lets admins in without onboarding", async () => {
    await signedIn({ role: "ADMIN" });
    expect((await requirePermission("admin.users.read")).role).toBe("ADMIN");
    await expectRedirect(requirePermission("admin.settings.manage"), "/unauthorized");
  });
});

describe("requireActor", () => {
  it("throws the documented errors in order", async () => {
    expect(await catchError(requireActor())).toBeInstanceOf(UnauthenticatedError);

    await signedIn({ role: null, emailVerified: false });
    const incomplete = await catchError(requireActor({ requireVerifiedEmail: true }));
    expect(incomplete).toBeInstanceOf(ForbiddenError);
    expect((incomplete as ForbiddenError).message).toBe("Finish setting up your account first.");
    expect(await catchError(requireActor({ allowIncompleteOnboarding: true, roles: ["CLIENT"] }))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(requireActor({ allowIncompleteOnboarding: true, requireVerifiedEmail: true }))).toBeInstanceOf(
      MembershipRequiredError,
    );
    expect(
      await catchError(requireActor({ allowIncompleteOnboarding: true, requireVerifiedEmail: true, membership: "exempt" })),
    ).toBeInstanceOf(EmailNotVerifiedError);
    const actor = await requireActor({ allowIncompleteOnboarding: true, membership: "exempt" });
    expect(actor.supportView).toBeNull();
  });

  it("enforces the Payment Shield by default", async () => {
    const user = await signedIn({ role: "CLIENT", membership: "none" });
    const error = await catchError(requireActor());
    expect(error).toBeInstanceOf(MembershipRequiredError);
    expect((error as MembershipRequiredError).status).toBe(402);
    expect((await requireActor({ membership: "exempt" })).membership.hasAccess).toBe(false);

    await grantMembership(user.userId, { status: "ACTIVE", currentPeriodEnd: daysFromNow(-1) });
    expect(await catchError(requireActor())).toBeInstanceOf(MembershipRequiredError);
    await grantMembership(user.userId);
    expect((await requireActor()).membership.status).toBe("ACTIVE");
  });

  it("lets staff through without a membership", async () => {
    await signedIn({ role: "ADMIN" });
    expect((await requireActor({ permission: "admin.users.manage" })).membership).toMatchObject({ status: "STAFF", hasAccess: true });
  });
});

describe("requireApiViewer", () => {
  it("throws 401, 403 and 402 instead of redirecting", async () => {
    expect(await catchError(requireApiViewer())).toBeInstanceOf(UnauthenticatedError);
    const user = await signedIn({ role: "FREELANCER", membership: "none" });
    expect(await catchError(requireApiViewer({ roles: ["CLIENT"] }))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(requireApiViewer())).toBeInstanceOf(MembershipRequiredError);
    expect((await requireApiViewer({ membership: "exempt" })).id).toBe(user.userId);
    await grantMembership(user.userId);
    expect((await requireApiViewer({ roles: ["FREELANCER"] })).membership.status).toBe("ACTIVE");
  });
});
