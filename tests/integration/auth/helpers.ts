import type { Types } from "mongoose";
import type { Role } from "@/lib/domain/enums";
import { getAuth } from "@/server/auth/auth";
import { createCredentialUser } from "@/server/auth/admin-users";
import type { Actor } from "@/server/auth/viewer";
import { getMembership } from "@/server/billing/entitlements";
import { toObjectId } from "@/server/db/dto";
import { waitForPendingEmails } from "@/server/email";
import { EmailOutboxModel, type EmailOutboxAttrs } from "@/server/models/email-outbox";
import { SubscriptionModel, type SubscriptionAttrs, type SubscriptionDocument } from "@/server/models/subscription";
import type { UserDocument } from "@/server/models/user";
import { actorFromUser, applyMembershipFixture, createSubscription, daysFromNow, type MembershipFixture } from "../../factories";
import { refreshFixtureMembership } from "../../factories/membership";
import { getCookieStore, setCookies, setRequestHeaders } from "../../helpers/next";

/**
 * Shared helpers for the auth and platform integration tests: real accounts
 * created through Better Auth, sessions turned into request cookies, and the
 * development email outbox.
 */

export const TEST_PASSWORD = "correct horse battery staple";

let counter = 0;

export function uniqueEmail(prefix = "member"): string {
  counter += 1;
  return `${prefix}.${counter}.${Date.now().toString(36)}@forge.test`;
}

export interface PasswordUser {
  userId: string;
  email: string;
  password: string;
  username: string | null;
}

export async function createPasswordUser(
  options: {
    role?: Role | null;
    email?: string;
    fullName?: string;
    emailVerified?: boolean;
    isDemo?: boolean;
    isShowcase?: boolean;
    onboardingCompleted?: boolean;
    password?: string;
    /**
     * Payment Shield (§18) for real CLIENT and FREELANCER accounts: which
     * membership to store (tests/factories/membership.ts). Default "active",
     * like the factories; admins, demo accounts and accounts without a role
     * get none.
     */
    membership?: MembershipFixture;
    /** Shorthand: `true` is membership "active", `false` is "none" (`membership` wins). */
    member?: boolean;
  } = {},
): Promise<PasswordUser> {
  const email = options.email ?? uniqueEmail(options.role?.toLowerCase() ?? "member");
  const password = options.password ?? TEST_PASSWORD;
  const role = options.role === undefined ? "FREELANCER" : options.role;
  const { userId, username } = await createCredentialUser({
    email,
    fullName: options.fullName ?? "Meera Iyer",
    password,
    role,
    emailVerified: options.emailVerified ?? true,
    isDemo: options.isDemo ?? false,
    isShowcase: options.isShowcase,
    onboardingCompleted: options.onboardingCompleted,
  });
  const fixture = options.membership ?? (options.member === false ? "none" : "active");
  await applyMembershipFixture({ _id: toObjectId(userId), role, isDemo: options.isDemo ?? false }, fixture);
  return { userId, email, password, username };
}

/**
 * An ACTIVE paid membership for `user` (factory defaults: monthly, Razorpay
 * TEST payment, 30 days left), as a verified checkout leaves it. Updates the
 * user's one real subscription record when it exists (§8 allows one per user);
 * demo subscriptions (`isDemo: true`) are always new records.
 */
export async function grantMembership(
  user: Types.ObjectId | string,
  overrides: Partial<SubscriptionAttrs> = {},
): Promise<SubscriptionDocument> {
  const userId = typeof user === "string" ? toObjectId(user) : user;
  const existing = overrides.isDemo ? null : await SubscriptionModel.findOne({ user: userId, isDemo: false });
  if (!existing) return createSubscription({ user: userId, ...overrides });
  existing.set({
    status: "ACTIVE",
    source: "PAYMENT",
    environment: "TEST",
    endedReason: null,
    currentPeriodStart: new Date(),
    currentPeriodEnd: daysFromNow(30),
    cancelAtPeriodEnd: false,
    cancelledAt: null,
    revokedAt: null,
    revokedBy: null,
    ...overrides,
  });
  const saved = await existing.save();
  await refreshFixtureMembership(userId);
  return saved;
}

/** `actorFromUser` with the membership the database grants (what `requireActor` would compute). */
export async function memberActor(user: UserDocument): Promise<Actor> {
  const membership = await getMembership({ id: user._id.toHexString(), role: user.role ?? null, isDemo: Boolean(user.isDemo) });
  return actorFromUser(user, { membership });
}

/** Cookies from Set-Cookie headers, decoded (the mock cookie store encodes them again). */
export function cookiesFromSetCookie(headers: Headers): Record<string, string> {
  const jar: Record<string, string> = {};
  for (const line of headers.getSetCookie()) {
    const pair = line.split(";")[0] ?? "";
    const index = pair.indexOf("=");
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    const value = decodeURIComponent(pair.slice(index + 1).trim());
    if (value) jar[name] = value;
  }
  return jar;
}

/** Signs in through Better Auth and makes the session cookies part of the next requests. */
export async function signIn(email: string, password: string = TEST_PASSWORD): Promise<Record<string, string>> {
  const result = await (await getAuth()).api.signInEmail({ body: { email, password }, returnHeaders: true });
  const jar = cookiesFromSetCookie(result.headers);
  const existing = Object.fromEntries([...getCookieStore()].map(([name, cookie]) => [name, cookie.value]));
  setCookies({ ...existing, ...jar });
  return jar;
}

/** A request from `ip` (rate limits are keyed by it). */
export function requestFrom(ip: string, extra: Record<string, string> = {}): void {
  setRequestHeaders({ "x-forwarded-for": ip, "user-agent": "vitest", ...extra });
}

export async function emailsTo(address: string): Promise<(EmailOutboxAttrs & { _id: unknown })[]> {
  await waitForPendingEmails();
  return EmailOutboxModel.find({ to: address.toLowerCase() }).sort({ createdAt: 1, _id: 1 }).lean();
}

/** The first absolute http(s) link in an email's text body that contains `fragment`. */
export function linkIn(email: Pick<EmailOutboxAttrs, "text">, fragment: string): string {
  const match = email.text.match(/https?:\/\/\S+/g)?.find((url) => url.includes(fragment));
  if (!match) throw new Error(`No link containing "${fragment}" in the email`);
  return match;
}
