import { MongoNetworkError } from "mongodb";
import { notFound, redirect } from "next/navigation";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { actionFailure, createAction, createPublicAction } from "@/server/actions/_lib/action";
import { startSupportView } from "@/server/auth/support-view";
import { ConflictError, PlanLimitError } from "@/server/errors";
import { logger } from "@/server/logger";
import { UserModel } from "@/server/models/user";
import { setupTestDatabase } from "../../helpers/db";
import { expectNotFound, expectRedirect } from "../../helpers/next";
import { actorFromUser } from "../../factories";
import { createPasswordUser, grantMembership, requestFrom, signIn } from "./helpers";

setupTestDatabase();

const echo = createAction({
  name: "tests.echo",
  schema: z.object({ title: z.string().trim().min(3, "Too short.") }),
  handler: async (input, { actor }) => ({ title: input.title, actorId: actor.id }),
});

/** Signs in a new account (CLIENT and FREELANCER accounts are members unless a test says otherwise). */
async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

describe("createAction", () => {
  it("parses the input and passes the actor to the handler", async () => {
    const user = await signedIn();
    expect(await echo({ title: "  Logo design  " })).toEqual({ ok: true, data: { title: "Logo design", actorId: user.userId } });
  });

  it("turns Zod issues into field errors keyed by dotted path, with root for form-level issues", async () => {
    await signedIn();
    const action = createAction({
      name: "tests.nested",
      schema: z
        .object({
          title: z.string().min(3, "Too short."),
          items: z.array(z.object({ name: z.string().min(1, "Name the item.") })),
        })
        .refine(() => false, "The form is not complete."),
      handler: async () => "unreachable",
    });
    const result = await action({ title: "x", items: [{ name: "ok" }, { name: "" }] });
    expect(result).toEqual({
      ok: false,
      error: {
        code: "VALIDATION",
        message: "Please check the highlighted fields.",
        fieldErrors: { title: ["Too short."], "items.1.name": ["Name the item."], root: ["The form is not complete."] },
      },
    });

    const formLevel = await action({ title: "Valid title", items: [] });
    expect(formLevel).toMatchObject({ ok: false, error: { fieldErrors: { root: ["The form is not complete."] } } });
  });

  it("validates before checking the session", async () => {
    const result = await echo({ title: "x" });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
  });

  it("requires a signed-in user", async () => {
    expect(await echo({ title: "Logo design" })).toEqual({
      ok: false,
      error: { code: "UNAUTHENTICATED", message: "Please sign in to continue." },
    });
  });

  it("enforces roles and permissions", async () => {
    await signedIn({ role: "FREELANCER" });
    const clientsOnly = createAction({
      name: "tests.clients_only",
      schema: z.object({}),
      roles: ["CLIENT"],
      handler: async () => "ok",
    });
    const adminsOnly = createAction({
      name: "tests.admins_only",
      schema: z.object({}),
      permission: "admin.access",
      handler: async () => "ok",
    });
    expect(await clientsOnly({})).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await adminsOnly({})).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("requires finished onboarding unless the action allows otherwise", async () => {
    await signedIn({ role: null });
    // Accounts without a role have no membership yet; onboarding actions are exempt (§18).
    const onboarding = createAction({
      name: "onboarding.tests",
      schema: z.object({}),
      allowIncompleteOnboarding: true,
      membership: "exempt",
      handler: async () => "ok",
    });
    expect(await echo({ title: "Logo design" })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await onboarding({})).toEqual({ ok: true, data: "ok" });
  });

  it("requires a verified email when asked to", async () => {
    await signedIn({ emailVerified: false });
    const verifiedOnly = createAction({
      name: "tests.verified_only",
      schema: z.object({}),
      requireVerifiedEmail: true,
      handler: async () => "ok",
    });
    expect(await verifiedOnly({})).toMatchObject({ ok: false, error: { code: "EMAIL_NOT_VERIFIED" } });
    expect(await echo({ title: "Logo design" })).toMatchObject({ ok: true });
  });

  it("rejects every mutation during a support view", async () => {
    const target = await createPasswordUser({ role: "CLIENT" });
    const admin = await signedIn({ role: "ADMIN" });
    const adminDoc = await UserModel.findById(admin.userId).orFail();
    await startSupportView(actorFromUser(adminDoc), target.userId, "Investigating a billing question from support.");
    const handler = vi.fn(async () => "changed");
    const action = createAction({ name: "tests.mutation", schema: z.object({}), handler });
    expect(await action({})).toEqual({
      ok: false,
      error: { code: "READ_ONLY", message: "Support view is read-only. End the support view to make changes." },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("requires membership unless the action is exempt", async () => {
    const user = await signedIn({ role: "CLIENT", member: false });
    expect(await echo({ title: "Logo design" })).toEqual({
      ok: false,
      error: { code: "MEMBERSHIP_REQUIRED", message: "An active FORGE membership is required for this. See the membership page for details." },
    });
    const exempt = createAction({
      name: "tests.exempt",
      schema: z.object({}),
      membership: "exempt",
      handler: async (_input, { actor }) => actor.membership.status,
    });
    expect(await exempt({})).toEqual({ ok: true, data: "NONE" });
    await grantMembership(user.userId);
    expect(await echo({ title: "Logo design" })).toMatchObject({ ok: true });
  });

  it("rate-limits per actor and action", async () => {
    const user = await signedIn();
    const limited = createAction({
      name: "tests.limited",
      schema: z.object({}),
      rateLimit: { limit: 2, windowSec: 600 },
      handler: async () => "ok",
    });
    expect(await limited({})).toMatchObject({ ok: true });
    expect(await limited({})).toMatchObject({ ok: true });
    const third = await limited({});
    expect(third).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    if (!third.ok) expect(third.error.retryAfterSec).toBeGreaterThan(0);

    // Another user has their own budget.
    const other = await createPasswordUser();
    await signIn(other.email);
    expect(await limited({})).toMatchObject({ ok: true });
    expect(user.userId).not.toBe(other.userId);
  });

  it("returns AppErrors as they are and hides unexpected errors", async () => {
    await signedIn();
    const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const planLimited = createAction({
      name: "tests.plan_limited",
      schema: z.object({}),
      handler: async () => {
        throw new PlanLimitError("You have used all 10 proposals this month.");
      },
    });
    const broken = createAction({
      name: "tests.broken",
      schema: z.object({}),
      handler: async () => {
        throw new Error("secret internal detail");
      },
    });
    expect(await planLimited({})).toEqual({
      ok: false,
      error: { code: "PLAN_LIMIT", message: "You have used all 10 proposals this month." },
    });
    const result = await broken({});
    expect(result).toEqual({ ok: false, error: { code: "INTERNAL", message: "Something went wrong. Please try again." } });
    expect(JSON.stringify(result)).not.toContain("secret internal detail");
    expect(errorSpy).toHaveBeenCalledWith("action.unexpected_error", expect.objectContaining({ action: "tests.broken" }));
  });

  it("maps duplicate keys to CONFLICT and lost connections to DATABASE_UNAVAILABLE", () => {
    vi.spyOn(logger, "error").mockImplementation(() => undefined);
    vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const duplicate = Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });
    expect(actionFailure("tests.duplicate", duplicate)).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    const offline = new MongoNetworkError("connection refused");
    expect(actionFailure("tests.offline", offline)).toMatchObject({ ok: false, error: { code: "DATABASE_UNAVAILABLE" } });
    expect(actionFailure("tests.conflict", new ConflictError())).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
  });

  it("lets redirect() and notFound() through", async () => {
    await signedIn();
    const redirecting = createAction({
      name: "tests.redirecting",
      schema: z.object({}),
      handler: async () => redirect("/dashboard/proposals"),
    });
    const missing = createAction({
      name: "tests.missing",
      schema: z.object({}),
      handler: async () => notFound(),
    });
    await expectRedirect(redirecting({}), "/dashboard/proposals");
    await expectNotFound(missing({}));
  });

  it("adds the success message", async () => {
    await signedIn();
    const fixed = createAction({ name: "tests.fixed", schema: z.object({}), successMessage: "Saved.", handler: async () => 3 });
    const computed = createAction({
      name: "tests.computed",
      schema: z.object({}),
      successMessage: (count: number) => `${count} items saved.`,
      handler: async () => 3,
    });
    expect(await fixed({})).toEqual({ ok: true, data: 3, message: "Saved." });
    expect(await computed({})).toEqual({ ok: true, data: 3, message: "3 items saved." });
  });
});

describe("createPublicAction", () => {
  const contact = createPublicAction({
    name: "tests.contact",
    schema: z.object({ message: z.string().min(1) }),
    rateLimit: { limit: 2, windowSec: 600 },
    handler: async (input, { viewer, ip }) => ({ message: input.message, viewerId: viewer?.id ?? null, ip }),
  });

  it("works signed out and passes the client IP", async () => {
    requestFrom("203.0.113.77");
    expect(await contact({ message: "Hello" })).toEqual({ ok: true, data: { message: "Hello", viewerId: null, ip: "203.0.113.77" } });
  });

  it("passes the viewer when signed in", async () => {
    const user = await signedIn();
    requestFrom("203.0.113.78");
    expect(await contact({ message: "Hello" })).toEqual({
      ok: true,
      data: { message: "Hello", viewerId: user.userId, ip: "203.0.113.78" },
    });
  });

  it("rate-limits per client IP", async () => {
    requestFrom("203.0.113.79");
    expect(await contact({ message: "1" })).toMatchObject({ ok: true });
    expect(await contact({ message: "2" })).toMatchObject({ ok: true });
    expect(await contact({ message: "3" })).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    requestFrom("203.0.113.80");
    expect(await contact({ message: "4" })).toMatchObject({ ok: true });
  });
});
