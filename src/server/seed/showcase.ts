import "server-only";
import { Types } from "mongoose";
import { env } from "@/lib/env";
import { createCredentialUser } from "@/server/auth/admin-users";
import { connectDB } from "@/server/db/connect";
import { ConflictError } from "@/server/errors";
import { UserModel } from "@/server/models/user";
import { getPlatformSettings } from "@/server/services/settings";
import { SHOWCASE_EMAILS, SHOWCASE_PEOPLE, type ShowcaseIds } from "./build/assemble";

/**
 * Showcase accounts: two labelled demo accounts (one freelancer, one client)
 * that can sign in, so a visitor can see the product from the inside. They
 * exist only when `DEMO_SHOWCASE_PASSWORD` is set at seed time, and they can
 * sign in only while `features.showcaseLogins` is on (checked by Better
 * Auth's session hook as well as here). They act only on demo records.
 */

export type ShowcaseAccount = "FREELANCER" | "CLIENT";

export const SHOWCASE_ACCOUNTS: readonly ShowcaseAccount[] = ["FREELANCER", "CLIENT"];

export function showcaseEmail(account: ShowcaseAccount): string {
  return SHOWCASE_EMAILS[account];
}

export function showcasePasswordConfigured(): boolean {
  return Boolean(env().DEMO_SHOWCASE_PASSWORD);
}

/** Creates both accounts through Better Auth (credential login) for a seed batch. */
export async function createShowcaseAccounts(batchId: string): Promise<ShowcaseIds | null> {
  const password = env().DEMO_SHOWCASE_PASSWORD;
  if (!password) return null;
  await connectDB();
  const taken = await UserModel.find({ email: { $in: Object.values(SHOWCASE_EMAILS) } }).select({ email: 1 }).lean();
  if (taken.length > 0) throw new ConflictError("The showcase accounts already exist. Reset the demo data before seeding again.");
  const ids: Partial<Record<ShowcaseAccount, Types.ObjectId>> = {};
  for (const account of SHOWCASE_ACCOUNTS) {
    const person = SHOWCASE_PEOPLE[account];
    const created = await createCredentialUser({
      email: SHOWCASE_EMAILS[account],
      fullName: person.fullName,
      password,
      role: account,
      emailVerified: true,
      isDemo: true,
      isShowcase: true,
      demoBatchId: batchId,
      onboardingCompleted: true,
    });
    ids[account] = new Types.ObjectId(created.userId);
  }
  const freelancer = ids.FREELANCER;
  const client = ids.CLIENT;
  if (!freelancer || !client) throw new Error("demo showcase: an account was not created");
  return { freelancer, client };
}

export interface ShowcaseAvailability {
  /** Showcase sign-in is possible right now. */
  enabled: boolean;
  passwordConfigured: boolean;
  featureEnabled: boolean;
  accounts: { account: ShowcaseAccount; email: string; exists: boolean }[];
}

export async function showcaseAvailability(): Promise<ShowcaseAvailability> {
  const passwordConfigured = showcasePasswordConfigured();
  const settings = await getPlatformSettings();
  await connectDB();
  const users = await UserModel.find({ email: { $in: Object.values(SHOWCASE_EMAILS) }, isDemo: true, isShowcase: true, deletedAt: null, status: "ACTIVE" })
    .select({ email: 1 })
    .lean();
  const existing = new Set(users.map((user) => user.email));
  const accounts = SHOWCASE_ACCOUNTS.map((account) => ({ account, email: SHOWCASE_EMAILS[account], exists: existing.has(SHOWCASE_EMAILS[account]) }));
  const featureEnabled = settings.features.showcaseLogins;
  return { enabled: passwordConfigured && featureEnabled && accounts.some((entry) => entry.exists), passwordConfigured, featureEnabled, accounts };
}

/** The password for a showcase sign-in, or null when showcase sign-in is unavailable. */
export function showcasePassword(): string | null {
  return env().DEMO_SHOWCASE_PASSWORD ?? null;
}
