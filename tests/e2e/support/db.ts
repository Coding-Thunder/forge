// What: read/update helpers on the E2E database (forge_e2e) for Playwright specs: users, the email outbox (verification links), subscriptions, a contract's payment mode, transactions, webhook events, audit logs, record counts (real and demo), and cross-test locks for the few specs that change platform-wide state.
// Inputs: the E2E MongoDB URI and database name; any other target is refused before a connection is opened. Writes also require the "development" marker.
// Outputs: plain documents from forge_e2e (MongoDB driver types); helpers that wait for asynchronous writes such as emails.
import { randomBytes } from "node:crypto";
import { MongoClient, MongoServerError, ObjectId, type Collection, type Db, type Document, type Filter } from "mongodb";
import { E2E_DB_NAME, E2E_MONGODB_URI } from "./constants";
import { e2eTargetProblem } from "./env";
import { waitFor, type WaitOptions } from "./wait";

export type IdLike = string | ObjectId;

/**
 * Collections that can hold demo records (src/server/seed/collections.ts,
 * DEMO_COLLECTIONS). The demo-safety spec counts them before and after a reset.
 */
export const DEMO_CAPABLE_COLLECTIONS = [
  "users",
  "freelancerProfiles",
  "clientProfiles",
  "portfolioProjects",
  "jobs",
  "proposals",
  "jobInvitations",
  "savedJobs",
  "contracts",
  "milestones",
  "reviews",
  "conversations",
  "messages",
  "notifications",
  "subscriptions",
  "transactions",
  "disputes",
  "reports",
  "invoices",
  "withdrawals",
  "files",
] as const;

/**
 * Cross-test locks (collection `e2eLocks`, dropped with the rest of forge_e2e
 * by every run's reset). A lock is a reader-writer lease:
 *
 * - "shared" holders run side by side (a crawler that must not see demo data
 *   appear or disappear under it);
 * - an "exclusive" holder runs alone (the demo-safety spec seeding and
 *   resetting demo data, or a spec saving platform settings). It takes the
 *   writer slot first, which stops new shared holders, then waits for the
 *   current ones to finish.
 *
 * Every holder has a lease (`expiresAt`); a holder whose test died is
 * dropped once its lease runs out, so a crash never blocks the run for long.
 */
export type LockMode = "shared" | "exclusive";

export interface LockOptions {
  /** How long the lock may be held before others may take it over (default 6 minutes). */
  leaseMs?: number;
  /** How long to wait for the lock (default 8 minutes). */
  timeoutMs?: number;
  /** Who holds it (for the timeout message), e.g. the test title. */
  holder?: string;
}

interface LockHolder {
  owner: string;
  holder: string;
  expiresAt: Date;
}

interface LockRecord {
  _id: string;
  writer?: (LockHolder & { active: boolean }) | null;
  readers?: LockHolder[];
}

const LOCKS_COLLECTION = "e2eLocks";

function isDuplicateKey(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface UserRecord extends Document {
  _id: ObjectId;
  fullName: string;
  email: string;
  emailVerified: boolean;
  username: string | null;
  role: "SUPER_ADMIN" | "ADMIN" | "CLIENT" | "FREELANCER" | null;
  status: "ACTIVE" | "SUSPENDED" | "BANNED" | "DEACTIVATED";
  isDemo?: boolean;
  subscription?: ObjectId | null;
  onboarding?: { step: number; completedAt?: Date | null };
  createdAt?: Date;
}

export interface OutboxEmail {
  id: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  status: string;
  category: string;
  transport: string;
  createdAt: Date;
}

export interface SubscriptionRecord extends Document {
  _id: ObjectId;
  user: ObjectId;
  plan: string;
  status: string;
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  cancelAtPeriodEnd?: boolean;
  isDemo?: boolean;
  createdAt?: Date;
}

export interface TransactionRecord extends Document {
  _id: ObjectId;
  user: ObjectId;
  kind: string;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  environment: string;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  failureReason?: string | null;
  createdAt?: Date;
}

export function toObjectId(id: IdLike): ObjectId {
  if (id instanceof ObjectId) return id;
  if (!ObjectId.isValid(id)) throw new Error(`Not an ObjectId: ${id}`);
  return new ObjectId(id);
}

/** Decodes the entities email templates use in attributes (&amp; last, so "&amp;lt;" stays "&lt;"). */
function decodeEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&#x2F;|&#47;/gi, "/")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Every http(s) link in an email: `href` attributes of the HTML first, then URLs in the plain text; unique, in order. */
export function extractEmailLinks(email: { html: string; text: string }): string[] {
  const links: string[] = [];
  for (const match of email.html.matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const value = match[1] ?? match[2];
    if (value) links.push(decodeEntities(value));
  }
  for (const match of email.text.matchAll(/https?:\/\/[^\s<>"')]+/gi)) links.push(match[0]);
  return [...new Set(links.filter((link) => /^https?:\/\//i.test(link)))];
}

function subjectMatches(subject: string, pattern: string | RegExp | undefined): boolean {
  if (pattern === undefined) return true;
  return typeof pattern === "string" ? subject.toLowerCase().includes(pattern.toLowerCase()) : pattern.test(subject);
}

export class E2EDatabase {
  readonly uri: string;
  readonly dbName: string;
  private client: MongoClient | null = null;
  private connecting: Promise<Db> | null = null;
  private marker: string | null = null;

  constructor(uri: string = E2E_MONGODB_URI, dbName: string = E2E_DB_NAME) {
    const problem = e2eTargetProblem(uri, dbName);
    if (problem) throw new Error(`E2EDatabase: ${problem}`);
    this.uri = uri;
    this.dbName = dbName;
  }

  /** The forge_e2e database (connects on first use; refuses a database marked production). */
  db(): Promise<Db> {
    this.connecting ??= (async () => {
      const client = new MongoClient(this.uri, { serverSelectionTimeoutMS: 5_000, maxPoolSize: 4 });
      try {
        await client.connect();
      } catch (error) {
        await client.close().catch(() => undefined);
        throw new Error(
          `E2EDatabase: the dev MongoDB on 127.0.0.1:27018 is not reachable (run pnpm db:dev): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const db = client.db(this.dbName);
      const marker = await db.collection<{ _id: string; environment?: string }>("forgeMeta").findOne({ _id: "environment" });
      if (marker?.environment === "production") {
        await client.close();
        throw new Error("E2EDatabase: forge_e2e is marked as production. Refusing to use it.");
      }
      this.marker = marker?.environment ?? null;
      this.client = client;
      return db;
    })().catch((error: unknown) => {
      this.connecting = null;
      throw error;
    });
    return this.connecting;
  }

  async collection<T extends Document = Document>(name: string): Promise<Collection<T>> {
    return (await this.db()).collection<T>(name);
  }

  /** Writes are allowed only on a database the global setup marked "development". */
  private async writable<T extends Document = Document>(name: string): Promise<Collection<T>> {
    const collection = await this.collection<T>(name);
    if (this.marker !== "development") {
      throw new Error("E2EDatabase: forge_e2e is not marked as a development database (run the suite without E2E_SKIP_RESET once).");
    }
    return collection;
  }

  async close(): Promise<void> {
    const client = this.client;
    this.client = null;
    this.connecting = null;
    if (client) await client.close();
  }

  waitFor<T>(probe: () => Promise<T | null | undefined | false>, options?: WaitOptions): Promise<T> {
    return waitFor(probe, options);
  }

  // Users ------------------------------------------------------------------------------

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    return (await this.collection<UserRecord>("users")).findOne({ email: email.trim().toLowerCase() });
  }

  async userById(id: IdLike): Promise<UserRecord | null> {
    return (await this.collection<UserRecord>("users")).findOne({ _id: toObjectId(id) });
  }

  /** Waits for the account (sign-up writes it asynchronously from the browser's point of view). */
  waitForUser(email: string, options: WaitOptions = {}): Promise<UserRecord> {
    return waitFor(() => this.findUserByEmail(email), { message: `user ${email}`, ...options });
  }

  async setEmailVerified(email: string, verified = true): Promise<void> {
    const users = await this.writable<UserRecord>("users");
    const result = await users.updateOne({ email: email.trim().toLowerCase() }, { $set: { emailVerified: verified, updatedAt: new Date() } });
    if (result.matchedCount !== 1) throw new Error(`setEmailVerified: no user ${email}`);
  }

  async setUserStatus(userId: IdLike, status: UserRecord["status"], reason: string | null = null): Promise<void> {
    const users = await this.writable<UserRecord>("users");
    const result = await users.updateOne({ _id: toObjectId(userId) }, { $set: { status, statusReason: reason, updatedAt: new Date() } });
    if (result.matchedCount !== 1) throw new Error(`setUserStatus: no user ${String(userId)}`);
  }

  // Email outbox (EMAIL_TRANSPORT=outbox keeps bodies) ------------------------------------

  async emailsTo(address: string, subjectPattern?: string | RegExp): Promise<OutboxEmail[]> {
    const outbox = await this.collection("emailOutbox");
    const rows = await outbox
      .find({ to: address.trim().toLowerCase() })
      .sort({ createdAt: -1, _id: -1 })
      .limit(50)
      .toArray();
    return rows
      .map((row) => ({
        id: String(row._id),
        to: String(row.to ?? ""),
        subject: String(row.subject ?? ""),
        html: String(row.html ?? ""),
        text: String(row.text ?? ""),
        status: String(row.status ?? ""),
        category: String(row.category ?? ""),
        transport: String(row.transport ?? ""),
        createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(0),
      }))
      .filter((email) => subjectMatches(email.subject, subjectPattern));
  }

  /**
   * The newest email to `address` whose subject matches (substring, case
   * insensitive, or a RegExp). Waits for it; the error lists the subjects seen.
   */
  async latestEmailTo(address: string, subjectPattern?: string | RegExp, options: WaitOptions = {}): Promise<OutboxEmail> {
    try {
      return await waitFor(async () => (await this.emailsTo(address, subjectPattern))[0] ?? null, {
        timeoutMs: 15_000,
        message: `an email to ${address}${subjectPattern ? ` with subject ${String(subjectPattern)}` : ""}`,
        ...options,
      });
    } catch (error) {
      const seen = (await this.emailsTo(address)).map((email) => `"${email.subject}" (${email.status})`);
      throw new Error(`${error instanceof Error ? error.message : String(error)} Emails to ${address}: ${seen.length ? seen.join(", ") : "none"}.`);
    }
  }

  /** The first link in the newest matching email that matches `linkPattern` (e.g. /\/api\/auth\/verify-email/). */
  async emailLink(address: string, subjectPattern: string | RegExp | undefined, linkPattern: RegExp, options: WaitOptions = {}): Promise<string> {
    const email = await this.latestEmailTo(address, subjectPattern, options);
    const links = extractEmailLinks(email);
    const link = links.find((candidate) => linkPattern.test(candidate));
    if (!link) throw new Error(`No link matching ${String(linkPattern)} in "${email.subject}" to ${address}. Links: ${links.join(", ") || "none"}`);
    return link;
  }

  // Membership and payments ------------------------------------------------------------

  async subscriptionsFor(userId: IdLike): Promise<SubscriptionRecord[]> {
    return (await this.collection<SubscriptionRecord>("subscriptions")).find({ user: toObjectId(userId) }).sort({ createdAt: -1, _id: -1 }).toArray();
  }

  /** The subscription users.subscription points to, else the newest one. */
  async currentSubscription(userId: IdLike): Promise<SubscriptionRecord | null> {
    const user = await this.userById(userId);
    const subscriptions = await this.collection<SubscriptionRecord>("subscriptions");
    if (user?.subscription) {
      const referenced = await subscriptions.findOne({ _id: user.subscription });
      if (referenced) return referenced;
    }
    return (await this.subscriptionsFor(userId))[0] ?? null;
  }

  async transactionsFor(userId: IdLike, filter: { kind?: string; status?: string } = {}): Promise<TransactionRecord[]> {
    const query: Filter<TransactionRecord> = { user: toObjectId(userId) };
    if (filter.kind) query.kind = filter.kind;
    if (filter.status) query.status = filter.status;
    return (await this.collection<TransactionRecord>("transactions")).find(query).sort({ createdAt: -1, _id: -1 }).toArray();
  }

  async latestTransaction(userId: IdLike, kind?: string): Promise<TransactionRecord | null> {
    return (await this.transactionsFor(userId, kind ? { kind } : {}))[0] ?? null;
  }

  async transactionByOrderId(razorpayOrderId: string): Promise<TransactionRecord | null> {
    return (await this.collection<TransactionRecord>("transactions")).findOne({ razorpayOrderId });
  }

  async invoicesFor(userId: IdLike): Promise<Document[]> {
    return (await this.collection("invoices")).find({ user: toObjectId(userId) }).sort({ issuedAt: -1, _id: -1 }).toArray();
  }

  /**
   * Moves the end of the user's current subscription period (expiry and
   * renewal-reminder tests). Membership is computed from the database on every
   * request, so the app sees the change on the next page load.
   */
  async setSubscriptionPeriodEnd(userId: IdLike, date: Date, options: { subscriptionId?: IdLike } = {}): Promise<SubscriptionRecord> {
    const subscriptions = await this.writable<SubscriptionRecord>("subscriptions");
    const target = options.subscriptionId
      ? await subscriptions.findOne({ _id: toObjectId(options.subscriptionId), user: toObjectId(userId) })
      : await this.currentSubscription(userId);
    if (!target) throw new Error(`setSubscriptionPeriodEnd: user ${String(userId)} has no subscription`);
    const updated = await subscriptions.findOneAndUpdate(
      { _id: target._id },
      { $set: { currentPeriodEnd: date, updatedAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!updated) throw new Error("setSubscriptionPeriodEnd: the subscription disappeared");
    return updated;
  }

  /** Ends the current period one minute ago (the app applies expiry lazily on the next read). */
  expireMembership(userId: IdLike): Promise<SubscriptionRecord> {
    return this.setSubscriptionPeriodEnd(userId, new Date(Date.now() - 60_000));
  }

  /** Puts the period end `ms` from now (for example within the 3-day renewal window). */
  setMembershipEndingIn(userId: IdLike, ms: number): Promise<SubscriptionRecord> {
    return this.setSubscriptionPeriodEnd(userId, new Date(Date.now() + ms));
  }

  // Contracts --------------------------------------------------------------------------

  /**
   * Sets how one contract's milestones are paid. The app copies the platform's
   * milestone payment mode onto a contract when the offer is sent and never
   * changes it. Switching the shared setting mid-run would also switch the
   * contracts other tests create at the same time, so a spec that needs the
   * other mode sets it on its own contract right after the offer.
   */
  async setContractPaymentMode(contractId: IdLike, mode: "OFF_PLATFORM" | "RAZORPAY"): Promise<void> {
    const contracts = await this.writable("contracts");
    const result = await contracts.updateOne({ _id: toObjectId(contractId) }, { $set: { paymentMode: mode, updatedAt: new Date() } });
    if (result.matchedCount !== 1) throw new Error(`setContractPaymentMode: no contract ${String(contractId)}`);
  }

  // Webhooks, notifications, audit, settings ----------------------------------------------

  async webhookEvents(filter: { eventId?: string; event?: string } = {}): Promise<Document[]> {
    const query: Filter<Document> = {};
    if (filter.eventId) query.eventId = filter.eventId;
    if (filter.event) query.event = filter.event;
    return (await this.collection("webhookEvents")).find(query).sort({ receivedAt: -1, _id: -1 }).limit(100).toArray();
  }

  async notificationsFor(userId: IdLike): Promise<Document[]> {
    return (await this.collection("notifications")).find({ user: toObjectId(userId) }).sort({ createdAt: -1, _id: -1 }).limit(100).toArray();
  }

  async auditLogs(filter: { action?: string | RegExp; targetUser?: IdLike; actor?: IdLike } = {}, limit = 50): Promise<Document[]> {
    const query: Filter<Document> = {};
    if (filter.action) query.action = filter.action;
    if (filter.targetUser) query.targetUser = toObjectId(filter.targetUser);
    if (filter.actor) query.actor = toObjectId(filter.actor);
    return (await this.collection("auditLogs")).find(query).sort({ createdAt: -1, _id: -1 }).limit(limit).toArray();
  }

  /**
   * The platform settings document. Note: the app caches settings in process
   * for up to 60 s, so change settings through the admin UI (which invalidates
   * the cache) rather than here.
   */
  async platformSettings(): Promise<Document | null> {
    return (await this.collection("platformSettings")).findOne({ key: "global" });
  }

  // Counts and record snapshots ---------------------------------------------------------

  async countDocuments(name: string, filter: Filter<Document> = {}): Promise<number> {
    return (await this.collection(name)).countDocuments(filter);
  }

  /** Ids (hex) of the documents of `name` that match `filter`, sorted. */
  async idsOf(name: string, filter: Filter<Document> = {}): Promise<string[]> {
    const rows = await (await this.collection(name)).find(filter, { projection: { _id: 1 } }).toArray();
    return rows.map((row) => String(row._id)).sort();
  }

  /** Demo records (`isDemo: true`) per demo-capable collection. */
  async demoRecordCounts(): Promise<Record<(typeof DEMO_CAPABLE_COLLECTIONS)[number], number>> {
    const entries = await Promise.all(
      DEMO_CAPABLE_COLLECTIONS.map(async (name) => [name, await this.countDocuments(name, { isDemo: true })] as const),
    );
    return Object.fromEntries(entries) as Record<(typeof DEMO_CAPABLE_COLLECTIONS)[number], number>;
  }

  async userIdByEmail(email: string): Promise<string> {
    const user = await this.findUserByEmail(email);
    if (!user) throw new Error(`No user ${email} in forge_e2e`);
    return user._id.toHexString();
  }

  async supportSessionsFor(adminId: IdLike): Promise<Document[]> {
    return (await this.collection("supportSessions")).find({ admin: toObjectId(adminId) }).sort({ startedAt: -1, _id: -1 }).toArray();
  }

  // Cross-test locks (see LockMode) -------------------------------------------------------

  /** Runs `run` while holding the lock `name` in `mode`, then releases it (also when `run` throws). */
  async withLock<T>(name: string, mode: LockMode, run: () => Promise<T>, options: LockOptions = {}): Promise<T> {
    const release = await this.acquireLock(name, mode, options);
    try {
      return await run();
    } finally {
      await release();
    }
  }

  /** Waits for the lock `name` in `mode`; resolves with a function that releases it. */
  async acquireLock(name: string, mode: LockMode, options: LockOptions = {}): Promise<() => Promise<void>> {
    const locks = await this.writable<LockRecord>(LOCKS_COLLECTION);
    const leaseMs = options.leaseMs ?? 6 * 60_000;
    const timeoutMs = options.timeoutMs ?? 8 * 60_000;
    const owner = `${process.pid}-${randomBytes(6).toString("hex")}`;
    const holder = options.holder ?? owner;
    const deadline = Date.now() + timeoutMs;
    const lease = (): LockHolder => ({ owner, holder, expiresAt: new Date(Date.now() + leaseMs) });

    // Creates the lock document when it does not exist yet (racing creators: one wins, the others see E11000).
    try {
      await locks.insertOne({ _id: name, writer: null, readers: [] });
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
    }

    let writerSlot = false;
    for (;;) {
      const now = new Date();
      // Drop holders whose lease ran out (their test died without releasing).
      await locks.updateOne({ _id: name }, { $pull: { readers: { expiresAt: { $lte: now } } } });
      await locks.updateOne({ _id: name, "writer.expiresAt": { $lte: now } }, { $set: { writer: null } });

      if (mode === "shared") {
        const joined = await locks.updateOne({ _id: name, writer: null }, { $push: { readers: lease() } });
        if (joined.modifiedCount === 1) {
          return async () => {
            await locks.updateOne({ _id: name }, { $pull: { readers: { owner } } });
          };
        }
      } else {
        if (!writerSlot) {
          // Taking the writer slot stops new shared holders; current ones finish first.
          const claimed = await locks.updateOne({ _id: name, writer: null }, { $set: { writer: { ...lease(), active: false } } });
          writerSlot = claimed.modifiedCount === 1;
        } else {
          // Keep the claim alive while waiting.
          await locks.updateOne({ _id: name, "writer.owner": owner }, { $set: { "writer.expiresAt": lease().expiresAt } });
        }
        if (writerSlot) {
          const current = await locks.findOne({ _id: name });
          if (current?.writer?.owner !== owner) {
            writerSlot = false; // The claim expired and someone else took the slot.
          } else if ((current.readers ?? []).length === 0) {
            await locks.updateOne({ _id: name, "writer.owner": owner }, { $set: { "writer.active": true } });
            return async () => {
              await locks.updateOne({ _id: name, "writer.owner": owner }, { $set: { writer: null } });
            };
          }
        }
      }

      if (Date.now() >= deadline) {
        if (writerSlot) await locks.updateOne({ _id: name, "writer.owner": owner }, { $set: { writer: null } });
        const current = await locks.findOne({ _id: name });
        const holders = [current?.writer?.holder, ...(current?.readers ?? []).map((reader) => reader.holder)].filter(Boolean);
        throw new Error(`Timed out after ${timeoutMs} ms waiting for the E2E lock "${name}" (${mode}). Held by: ${holders.join("; ") || "nobody"}.`);
      }
      await sleep(400);
    }
  }
}
