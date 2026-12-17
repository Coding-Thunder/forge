import type { Actor } from "@/server/auth/viewer";
import { NO_MEMBERSHIP, type Membership } from "@/server/billing/entitlements";
import { UserModel, type UserAttrs, type UserDocument } from "@/server/models/user";
import { applyMembershipFixture, fixtureMembershipOf, type MembershipFixture } from "./membership";
import { nextFactoryId, pick } from "./sequence";

const FIRST_NAMES = ["Aarav", "Diya", "Kabir", "Meera", "Rohan", "Ananya", "Vikram", "Isha", "Arjun", "Saanvi"] as const;
const LAST_NAMES = ["Sharma", "Iyer", "Menon", "Pillai", "Gupta", "Das", "Rao", "Kulkarni", "Nair", "Joshi", "Banerjee"] as const;

export type UserOverrides = Partial<UserAttrs> & {
  /**
   * Payment Shield (§18) for real CLIENT and FREELANCER accounts: which
   * membership the factory stores ("active" by default; see
   * tests/factories/membership.ts for every fixture). Ignored for admins
   * (STAFF), demo accounts (DEMO) and accounts without a role.
   */
  membership?: MembershipFixture;
};

/**
 * An ACTIVE, verified FREELANCER with onboarding complete (override anything).
 * Emails are `user<n>@forge.test`; demo users (`isDemo: true`) get the
 * reserved demo domain `demo.forge.invalid`.
 *
 * Real CLIENT and FREELANCER accounts are paying members by default (an
 * ACTIVE monthly membership paid in Razorpay TEST mode, 30 days left), as
 * every account using the marketplace must be (§18). Pass
 * `membership: "none"` (or "pending", "failed", "expired", "refunded",
 * "revoked", "complimentary") to test the Payment Shield.
 */
export async function createUser(overrides: UserOverrides = {}): Promise<UserDocument> {
  const { membership = "active", ...attrs } = overrides;
  const n = nextFactoryId();
  const isDemo = attrs.isDemo ?? false;
  const user = await UserModel.create({
    fullName: `${pick(FIRST_NAMES, n)} ${pick(LAST_NAMES, n)}`,
    email: isDemo ? `demo.user.${n}@demo.forge.invalid` : `user${n}@forge.test`,
    emailVerified: true,
    username: isDemo ? `demo-user-${n}` : `user${n}`,
    role: "FREELANCER",
    status: "ACTIVE",
    authProviders: ["credential"],
    onboarding: { step: 10, completedAt: new Date() },
    isDemo,
    ...attrs,
  });
  await applyMembershipFixture(user, membership);
  return user;
}

export const createFreelancerUser = (overrides: UserOverrides = {}) => createUser({ role: "FREELANCER", ...overrides });
export const createClientUser = (overrides: UserOverrides = {}) => createUser({ role: "CLIENT", ...overrides });
export const createAdminUser = (overrides: UserOverrides = {}) => createUser({ role: "ADMIN", username: null, ...overrides });

function exemptMembership(status: "STAFF" | "DEMO"): Membership {
  return { ...NO_MEMBERSHIP, status, hasAccess: true };
}

/**
 * The membership `getMembership()` gives this user without looking at the
 * database: STAFF for admins, DEMO for demo accounts, otherwise NONE.
 */
export function staticMembershipOf(user: Pick<UserAttrs, "role" | "isDemo">): Membership {
  if (user.role === "ADMIN" || user.role === "SUPER_ADMIN") return exemptMembership("STAFF");
  if (user.isDemo) return exemptMembership("DEMO");
  return { ...NO_MEMBERSHIP };
}

/**
 * The Actor a signed-in `user` would get from `requireActor()` (no support
 * view). Synchronous, so it does not read the database: `membership`
 * defaults to the one the factory stored for the user when it was created
 * (`createUser`), otherwise `staticMembershipOf(user)` (STAFF, DEMO or NONE).
 * After changing a user's billing records yourself, pass `membership` or use
 * `createActor()` / the auth helpers' `memberActor()`.
 */
export function actorFromUser(user: UserDocument, options: { membership?: Membership } = {}): Actor {
  const role = user.role ?? null;
  const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
  const id = user._id.toHexString();
  return {
    id,
    role,
    fullName: user.fullName,
    username: user.username ?? null,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    emailVerificationAvailable: true,
    avatarUrl: user.avatar ?? null,
    status: user.status,
    isDemo: Boolean(user.isDemo),
    onboardingComplete: isAdmin || (role !== null && Boolean(user.onboarding?.completedAt)),
    onboardingStep: user.onboarding?.step ?? 1,
    membership: options.membership ?? fixtureMembershipOf(id) ?? staticMembershipOf(user),
    supportView: null,
  };
}

export interface ActorOverrides extends UserOverrides {
  /**
   * Payment Shield (§18) for CLIENT and FREELANCER accounts that are not demo
   * accounts. "active" (default) stores an ACTIVE paid membership for the user,
   * so `getMembership()`, `assertCanSubmitProposal()` and the guards agree with
   * the actor; "none" stores nothing (the actor has no access); the other
   * fixtures are described in tests/factories/membership.ts. Admins are
   * always STAFF and demo accounts DEMO.
   */
  membership?: MembershipFixture;
}

/** A user plus the matching Actor (membership computed from the database), for calling services directly. */
export async function createActor(overrides: ActorOverrides = {}): Promise<{ user: UserDocument; actor: Actor }> {
  const user = await createUser(overrides);
  return { user, actor: actorFromUser(user) };
}
