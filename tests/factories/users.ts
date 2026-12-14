import type { Actor } from "@/server/auth/viewer";
import { getMembership, NO_MEMBERSHIP, type Membership } from "@/server/billing/entitlements";
import { UserModel, type UserAttrs, type UserDocument } from "@/server/models/user";
import { createSubscription } from "./billing";
import { nextFactoryId, pick } from "./sequence";

const FIRST_NAMES = ["Aarav", "Diya", "Kabir", "Meera", "Rohan", "Ananya", "Vikram", "Isha", "Arjun", "Saanvi"] as const;
const LAST_NAMES = ["Sharma", "Iyer", "Menon", "Pillai", "Gupta", "Das", "Rao", "Kulkarni", "Nair", "Joshi", "Banerjee"] as const;

export type UserOverrides = Partial<UserAttrs>;

/**
 * An ACTIVE, verified FREELANCER with onboarding complete (override anything).
 * Emails are `user<n>@forge.test`; demo users (`isDemo: true`) get the
 * reserved demo domain `demo.forge.invalid`.
 */
export async function createUser(overrides: UserOverrides = {}): Promise<UserDocument> {
  const n = nextFactoryId();
  const isDemo = overrides.isDemo ?? false;
  return UserModel.create({
    fullName: `${pick(FIRST_NAMES, n)} ${pick(LAST_NAMES, n)}`,
    email: isDemo ? `demo.user.${n}@demo.forge.invalid` : `user${n}@forge.test`,
    emailVerified: true,
    username: isDemo ? `demo-user-${n}` : `user${n}`,
    role: "FREELANCER",
    status: "ACTIVE",
    authProviders: ["credential"],
    onboarding: { step: 10, completedAt: new Date() },
    isDemo,
    ...overrides,
  });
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
 * view). Synchronous, so it does not read the database: `membership` defaults
 * to `staticMembershipOf(user)` (STAFF, DEMO or NONE). Pass `membership`, or
 * use `createActor()` (which stores a real membership), when the code under
 * test needs an ACTIVE member.
 */
export function actorFromUser(user: UserDocument, options: { membership?: Membership } = {}): Actor {
  const role = user.role ?? null;
  const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
  return {
    id: user._id.toHexString(),
    role,
    fullName: user.fullName,
    username: user.username ?? null,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    avatarUrl: user.avatar ?? null,
    status: user.status,
    isDemo: Boolean(user.isDemo),
    onboardingComplete: isAdmin || (role !== null && Boolean(user.onboarding?.completedAt)),
    onboardingStep: user.onboarding?.step ?? 1,
    membership: options.membership ?? staticMembershipOf(user),
    supportView: null,
  };
}

export interface ActorOverrides extends UserOverrides {
  /**
   * Payment Shield (§18) for CLIENT and FREELANCER accounts that are not demo
   * accounts. "active" (default) stores an ACTIVE paid membership for the user,
   * so `getMembership()`, `assertCanSubmitProposal()` and the guards agree with
   * the actor; "none" stores nothing (the actor has no access). Admins are
   * always STAFF and demo accounts DEMO.
   */
  membership?: "active" | "none";
}

/** A user plus the matching Actor (membership computed from the database), for calling services directly. */
export async function createActor(overrides: ActorOverrides = {}): Promise<{ user: UserDocument; actor: Actor }> {
  const { membership = "active", ...userOverrides } = overrides;
  const user = await createUser(userOverrides);
  const role = user.role ?? null;
  const isDemo = Boolean(user.isDemo);
  if (membership === "active" && (role === "CLIENT" || role === "FREELANCER") && !isDemo) {
    await createSubscription({ user: user._id });
  }
  const computed = await getMembership({ id: user._id.toHexString(), role, isDemo });
  return { user, actor: actorFromUser(user, { membership: computed }) };
}
