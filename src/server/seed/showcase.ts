import "server-only";
import { createHmac } from "node:crypto";
import { Types } from "mongoose";
import { env } from "@/lib/env";
import { createCredentialUser } from "@/server/auth/admin-users";
import { getAuth } from "@/server/auth/auth";
import { connectDB } from "@/server/db/connect";
import { ConflictError } from "@/server/errors";
import { UserModel } from "@/server/models/user";
import { getPlatformSettings } from "@/server/services/settings";
import { SHOWCASE_EMAILS, SHOWCASE_PEOPLE, type ShowcaseIds } from "./build/assemble";

/**
 * Showcase accounts (docs/ARCHITECTURE.md §17): two labelled demo accounts
 * (one freelancer, one client) that a visitor can open from /login to see
 * the product from the inside. Every initial seed creates them; they can
 * sign in only while `features.showcaseLogins` is on (checked by Better
 * Auth's session hook, by the viewer loader and here) and act only on demo
 * records.
 *
 * Their password never leaves the server: it is `DEMO_SHOWCASE_PASSWORD`
 * when set, otherwise derived per account from BETTER_AUTH_SECRET
 * (HMAC-SHA256 over a fixed label, base64url). It is never stored in plain
 * text, logged or sent to the browser. When it stops matching the stored
 * credential (the secret or the override changed, or another process seeded
 * with a different one), `repairShowcaseCredentials` re-hashes it: the
 * showcase sign-in does that by itself, and a super admin can do it from
 * /admin/demo-data.
 */

export type ShowcaseAccount = "FREELANCER" | "CLIENT";

export const SHOWCASE_ACCOUNTS: readonly ShowcaseAccount[] = ["FREELANCER", "CLIENT"];

/** Where the sample password comes from: the environment override or the derivation. */
export type ShowcasePasswordSource = "OVERRIDE" | "DERIVED";

/** The fixed label of the derivation; changing it changes every derived password. */
const SHOWCASE_PASSWORD_LABEL = "forge:showcase-password:v1";

export function showcaseEmail(account: ShowcaseAccount): string {
  return SHOWCASE_EMAILS[account];
}

export function showcasePasswordSource(): ShowcasePasswordSource {
  return env().DEMO_SHOWCASE_PASSWORD ? "OVERRIDE" : "DERIVED";
}

/** The sign-in password of a showcase account. Server only: never store, log or return it. */
export function showcasePassword(account: ShowcaseAccount): string {
  const settings = env();
  if (settings.DEMO_SHOWCASE_PASSWORD) return settings.DEMO_SHOWCASE_PASSWORD;
  return createHmac("sha256", settings.BETTER_AUTH_SECRET).update(`${SHOWCASE_PASSWORD_LABEL}:${account}`).digest("base64url");
}

/** Creates both accounts through Better Auth (credential login) for a seed batch. */
export async function createShowcaseAccounts(batchId: string): Promise<ShowcaseIds> {
  await connectDB();
  const taken = await UserModel.find({ email: { $in: Object.values(SHOWCASE_EMAILS) } }).select({ email: 1 }).lean();
  if (taken.length > 0) throw new ConflictError("The showcase accounts already exist. Reset the demo data before seeding again.");
  const ids: Partial<Record<ShowcaseAccount, Types.ObjectId>> = {};
  for (const account of SHOWCASE_ACCOUNTS) {
    const person = SHOWCASE_PEOPLE[account];
    const created = await createCredentialUser({
      email: SHOWCASE_EMAILS[account],
      fullName: person.fullName,
      password: showcasePassword(account),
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

export interface ShowcaseRepairReport {
  /** Accounts whose credential was rewritten (or added) for the current sample password. */
  repaired: ShowcaseAccount[];
  /** Accounts whose credential already matched. */
  unchanged: ShowcaseAccount[];
  /** Accounts that do not exist (an initial seed creates them). */
  missing: ShowcaseAccount[];
}

/**
 * Makes each showcase account's credential match the current sample password
 * (derived or `DEMO_SHOWCASE_PASSWORD`). Touches only the labelled showcase
 * accounts and nothing but their password hash: status, sessions and
 * records stay as they are.
 */
export async function repairShowcaseCredentials(accounts: readonly ShowcaseAccount[] = SHOWCASE_ACCOUNTS): Promise<ShowcaseRepairReport> {
  await connectDB();
  const context = await (await getAuth()).$context;
  const report: ShowcaseRepairReport = { repaired: [], unchanged: [], missing: [] };
  for (const account of accounts) {
    const user = await UserModel.findOne({ email: SHOWCASE_EMAILS[account], isDemo: true, isShowcase: true }).select({ _id: 1 }).lean();
    if (!user) {
      report.missing.push(account);
      continue;
    }
    const userId = user._id.toHexString();
    const password = showcasePassword(account);
    const credential = (await context.internalAdapter.findAccounts(userId)).find((entry) => entry.providerId === "credential" && entry.accountId === userId);
    if (credential?.password && (await context.password.verify({ hash: credential.password, password }))) {
      report.unchanged.push(account);
      continue;
    }
    const hash = await context.password.hash(password);
    if (credential) await context.internalAdapter.updatePassword(userId, hash);
    else await context.internalAdapter.linkAccount({ userId, providerId: "credential", accountId: userId, password: hash });
    await UserModel.updateOne({ _id: user._id }, { $addToSet: { authProviders: "credential" } });
    report.repaired.push(account);
  }
  return report;
}

export interface ShowcaseAvailability {
  /** Showcase sign-in is possible right now. */
  enabled: boolean;
  passwordSource: ShowcasePasswordSource;
  featureEnabled: boolean;
  accounts: { account: ShowcaseAccount; email: string; exists: boolean }[];
}

export async function showcaseAvailability(): Promise<ShowcaseAvailability> {
  const settings = await getPlatformSettings();
  await connectDB();
  const users = await UserModel.find({ email: { $in: Object.values(SHOWCASE_EMAILS) }, isDemo: true, isShowcase: true, deletedAt: null, status: "ACTIVE" })
    .select({ email: 1 })
    .lean();
  const existing = new Set(users.map((user) => user.email));
  const accounts = SHOWCASE_ACCOUNTS.map((account) => ({ account, email: SHOWCASE_EMAILS[account], exists: existing.has(SHOWCASE_EMAILS[account]) }));
  const featureEnabled = settings.features.showcaseLogins;
  return { enabled: featureEnabled && accounts.some((entry) => entry.exists), passwordSource: showcasePasswordSource(), featureEnabled, accounts };
}
