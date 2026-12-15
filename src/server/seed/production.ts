import "server-only";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import type { DemoBatchStatus } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { PLATFORM_SETTINGS_DEFAULTS } from "@/lib/domain/platform-settings";
import { env } from "@/lib/env";
import { pluralize } from "@/lib/format";
import { connectDB } from "@/server/db/connect";
import { assertProductionSeedTarget, ProductionSafetyError, type ProductionSeedMode, type ProductionSeedTarget } from "@/server/db/safety";
import { ConflictError, isAppError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { ClientProfileModel } from "@/server/models/client-profile";
import { DEMO_BATCH_LOCK, DemoMetadataModel, PRODUCTION_BATCH_PROFILE } from "@/server/models/demo-metadata";
import { JobModel } from "@/server/models/job";
import { PLATFORM_SETTINGS_KEY, PlatformSettingsModel } from "@/server/models/platform-settings";
import { UserModel } from "@/server/models/user";
import { isStale, type DemoBatchRecord } from "./batches";
import { validateSeedQuantities } from "./build/assemble";
import { DEMO_DOCUMENT_ORDER, type DemoDocuments } from "./build/documents";
import { DEMO_EMAIL_DOMAIN } from "./build/people";
import { DEMO_COLLECTIONS } from "./collections";
import { auditDemoOperation, invalidateDemoDependentCaches, loadTakenIdentifiers, resolveAnchor } from "./context";
import { taxonomyDigest } from "./digest";
import { buildProductionWorld, PRODUCTION_SEED_QUANTITIES, PRODUCTION_WORLD_PROFILE, type ProductionWorld } from "./production-world";
import { loadTaxonomy, type Taxonomy } from "./taxonomy";
import type { DemoProgress, IntegrityCheck, SeedQuantities } from "./types";
import { runVerify } from "./verify";
import { DOCUMENT_MODELS, writeDocuments, type WriteReport } from "./write";

/**
 * The production marketplace seed (`pnpm marketplace:seed-production`,
 * scripts/seed-production.ts; owner decision 2026-12-15). Server-only and
 * deliberately not exported from `@/server/seed`: the app never imports it.
 *
 * It only ever inserts. It never deletes or updates a document outside its
 * own batch record, never calls the destructive demo services (seed,
 * generate, reset, `removeDemoDocuments`, `settleRunningBatches`) and never
 * writes settings, credentials or anything financial:
 *
 * - `planProductionSeed` (dry run) reads: the guard, the preflight, the world
 *   built in memory and the collision checks. It writes nothing at all.
 * - `runProductionSeed` (`--yes`) claims ONE batch (profile PRODUCTION),
 *   writes the missing documents of its world and marks it COMPLETE once the
 *   counts and every integrity check pass. A COMPLETE batch makes it a no-op;
 *   an interrupted or FAILED batch is resumed (only missing documents are
 *   inserted, and the rebuilt world must equal the first attempt's, by
 *   digest). A failure marks the batch FAILED and deletes nothing.
 * - `verifyProductionSeed` (`--verify-only`) reads and checks the batch.
 *
 * Every later change to the batch record filters on the run's `claimToken`,
 * so a run that another run took over stops without touching it.
 */

export { PRODUCTION_SEED_QUANTITIES, PRODUCTION_WORLD_PROFILE };

/** What the operator does once the seed finished (web instances notice the new batch within a minute). */
export const PRODUCTION_SEED_NEXT_STEP = "Wait at least 60 seconds, then turn on Show demo data in Admin > Settings. Keep Showcase sign-ins off.";

const BUSY_MESSAGE = "Another run of the production seed is writing this batch right now. Wait for it to finish, then run the command again.";
const EXAMPLES = 5;
const ID_CHUNK = 1000;

/** Test-only options: refused unless NODE_ENV=test. */
export interface ProductionSeedTestOptions {
  /** Smaller quantities than the owner's (which take a while to build and check). */
  quantities?: SeedQuantities;
  /** Stop once at least this many documents were written... */
  interruptAfterDocuments?: number;
  /** ...as a failure (the batch is marked FAILED) or as a crash (the batch stays SEEDING, as when the process dies). */
  interruptAs?: "failure" | "crash";
}

export interface ProductionSeedOptions {
  /** Must name the connected database (`--confirm-database`). */
  confirmDatabase: string;
  /** PRNG seed of a new batch (`--seed`); defaults to DEMO_SEED. A resumed batch keeps its own: a different value is refused. */
  seed?: number;
  /** Anchor of a new batch (`--anchor`); defaults to now. A resumed batch keeps its own: a different value is refused. */
  anchor?: Date;
  /** Email of an active super admin (`--actor`): required to seed, checked by the dry run when given. */
  actorEmail?: string;
  onProgress?: (progress: DemoProgress) => void;
  test?: ProductionSeedTestOptions;
}

export interface ProductionBatchSummary {
  batchId: string;
  status: DemoBatchStatus;
  seed: number;
  anchorAt: string | null;
  attempts: number;
  /** Documents per collection the batch recorded when it completed (empty before). */
  counts: Record<string, number>;
  error: string | null;
}

export interface ProductionSeedPlan {
  target: ProductionSeedTarget;
  /** "would-create": no batch yet; "would-resume": a FAILED or stalled batch; "already-seeded": a COMPLETE batch (nothing to do). */
  status: "would-create" | "would-resume" | "already-seeded";
  /** The batch it would resume, or the complete one. */
  batch: ProductionBatchSummary | null;
  seed: number;
  anchorAt: string;
  /** The attempt a real run would be. */
  attempt: number;
  planned: Record<string, number>;
  /** Documents of the batch already stored (resume). */
  stored: Record<string, number>;
  /** World digest: provisional for a new batch (its id, and so every record id, is assigned when it is claimed). */
  digest: string | null;
  /** Resume: whether the rebuilt world equals the first attempt's (null when none was recorded). */
  digestMatches: boolean | null;
  checks: IntegrityCheck[];
  warnings: string[];
}

export interface ProductionSeedReport {
  target: ProductionSeedTarget;
  /** "seeded": this run finished the batch; "already-seeded": it was complete, nothing was written. */
  status: "seeded" | "already-seeded";
  resumed: boolean;
  batchId: string;
  attempt: number;
  seed: number;
  anchorAt: string;
  planned: Record<string, number>;
  inserted: Record<string, number>;
  skipped: Record<string, number>;
  digest: string | null;
  checks: IntegrityCheck[];
  warnings: string[];
  durationMs: number;
}

export interface ProductionVerifyReport {
  target: ProductionSeedTarget;
  batch: ProductionBatchSummary | null;
  ok: boolean;
  /** Documents of the batch stored now, per collection. */
  stored: Record<string, number>;
  checks: IntegrityCheck[];
}

/** A precondition failed; nothing was claimed or written. `checks` lists every check that ran (failed ones included). */
export class ProductionSeedRefusedError extends ConflictError {
  readonly checks: IntegrityCheck[];

  constructor(message: string, checks: IntegrityCheck[] = []) {
    super(message);
    this.name = "ProductionSeedRefusedError";
    this.checks = checks;
  }
}

/** Another run holds the batch. */
export class ProductionSeedBusyError extends ConflictError {
  constructor(readonly batchId: string) {
    super(BUSY_MESSAGE);
    this.name = "ProductionSeedBusyError";
  }
}

/** The run failed after it claimed the batch: the batch is FAILED (unless another run took it over) and nothing was deleted. */
export class ProductionSeedFailedError extends Error {
  readonly batchId: string;
  readonly checks: IntegrityCheck[];

  constructor(batchId: string, message: string, checks: IntegrityCheck[] = []) {
    super(message);
    this.name = "ProductionSeedFailedError";
    this.batchId = batchId;
    this.checks = checks;
  }
}

/** Another run took the batch over (this one's heartbeat had stopped); this run changes nothing more. */
class SupersededError extends Error {
  constructor(batchId: string) {
    super(`Another run took over batch ${batchId} while this one was running. This run stopped without changing it further.`);
    this.name = "SupersededError";
  }
}

/** Test hook: the process "died" (no failure handling runs). */
class SimulatedCrashError extends Error {
  constructor() {
    super("Simulated crash of the production seed (test hook).");
    this.name = "SimulatedCrashError";
  }
}

type BatchRecord = DemoBatchRecord;

interface Claim {
  batch: BatchRecord;
  claimToken: string;
  resumed: boolean;
}

interface Actor {
  id: string;
}

const check = (name: string, passed: boolean, details: string): IntegrityCheck => ({ name, passed, details });

function messageOf(error: unknown): string {
  if (isAppError(error) && error.fieldErrors) {
    const fields = Object.entries(error.fieldErrors).map(([field, messages]) => `${field}: ${messages.join(" ")}`);
    return [error.message, ...fields].join(" ");
  }
  return error instanceof Error ? error.message : String(error);
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000;
}

function newProductionBatchId(at: Date): string {
  const stamp = at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return `prod-seed-${stamp}-${randomBytes(3).toString("hex")}`;
}

function total(counts: Record<string, number>): number {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

function summary(batch: BatchRecord): ProductionBatchSummary {
  return {
    batchId: batch.batchId,
    status: batch.status,
    seed: batch.seed,
    anchorAt: batch.anchorAt ? batch.anchorAt.toISOString() : null,
    attempts: batch.attempts ?? 0,
    counts: { ...(batch.counts ?? {}) },
    error: batch.error ?? null,
  };
}

/** Test options are refused outside NODE_ENV=test, and so is anything but a test database for them. */
function assertTestOptions(options: ProductionSeedOptions): void {
  if (options.test !== undefined && env().NODE_ENV !== "test") {
    throw new ProductionSafetyError("Refusing to seed the marketplace: test options are only accepted under NODE_ENV=test.");
  }
}

async function begin(options: ProductionSeedOptions): Promise<ProductionSeedTarget> {
  assertTestOptions(options);
  await connectDB();
  const target = await assertProductionSeedTarget({ confirmDatabase: options.confirmDatabase });
  if (options.test !== undefined && target.mode !== "test") {
    throw new ProductionSafetyError("Refusing to seed the marketplace: test options are only accepted on an ephemeral test database.");
  }
  return target;
}

function expectedQuantities(options: ProductionSeedOptions): SeedQuantities {
  const quantities: SeedQuantities = { ...(options.test?.quantities ?? PRODUCTION_SEED_QUANTITIES) };
  validateSeedQuantities(quantities);
  return quantities;
}

/** Seed and anchor of a new batch (a resumed batch keeps its own). */
function newBatchParameters(options: ProductionSeedOptions): { seed: number; anchor: Date } {
  const seed = options.seed ?? env().DEMO_SEED;
  if (!Number.isSafeInteger(seed) || seed < 0) throw new ValidationError("The seed must be a whole number of 0 or more.", { seed: ["Enter a whole number."] });
  return { seed, anchor: resolveAnchor(options.anchor) };
}

function sameQuantities(recorded: Record<string, number> | null | undefined, expected: SeedQuantities): boolean {
  const keys = Object.keys(expected) as (keyof SeedQuantities)[];
  return Boolean(recorded) && Object.keys(recorded ?? {}).length === keys.length && keys.every((key) => recorded?.[key] === expected[key]);
}

/** The live production batch (SEEDING, COMPLETE or FAILED); more than one is refused. */
async function liveProductionBatch(): Promise<BatchRecord | null> {
  const live = await DemoMetadataModel.find({ profile: PRODUCTION_BATCH_PROFILE, status: { $in: ["SEEDING", "COMPLETE", "FAILED"] } })
    .sort({ startedAt: -1 })
    .lean<BatchRecord[]>();
  if (live.length > 1) {
    throw new ProductionSeedRefusedError(
      `There are ${live.length} production sample batches (${live.map((batch) => `${batch.batchId}: ${batch.status}`).join(", ")}); there must be at most one. Nothing was changed. Stop and ask the owner.`,
    );
  }
  return live[0] ?? null;
}

// --- Preflight (read-only) ---------------------------------------------------

interface Preflight {
  checks: IntegrityCheck[];
  warnings: string[];
  taxonomy: Taxonomy | null;
  taxonomyDigest: string | null;
  actor: Actor | null;
}

interface IndexedModel {
  modelName: string;
  collection: mongoose.Collection;
  init(): Promise<unknown>;
  diffIndexes(): Promise<{ toCreate: unknown[] }>;
}

const INDEXED_MODELS: readonly IndexedModel[] = [...Object.values(DOCUMENT_MODELS), DemoMetadataModel];

/** P1. Unique emails, usernames and slugs and the batch lock need their indexes (production builds none automatically). */
async function checkIndexes(): Promise<IntegrityCheck> {
  const missing: string[] = [];
  for (const model of INDEXED_MODELS) {
    // Waits for Mongoose's own automatic build outside production (autoIndex); in production it builds nothing.
    await model.init().catch(() => undefined);
    try {
      const diff = await model.diffIndexes();
      if (diff.toCreate.length > 0) missing.push(`${model.collection.collectionName} (${diff.toCreate.length})`);
    } catch (error) {
      missing.push(`${model.collection.collectionName} (its indexes could not be read: ${messageOf(error)})`);
    }
  }
  return missing.length === 0
    ? check("Indexes are built", true, "Every collection the seed writes has all its indexes, so unique emails, usernames and slugs and the batch lock are enforced.")
    : check("Indexes are built", false, `Missing indexes on ${missing.join(", ")}. Run pnpm db:init (on production: NODE_ENV=production pnpm db:init --allow-remote) first.`);
}

function booleanSetting(features: unknown, name: "demoMode" | "showcaseLogins"): boolean {
  if (typeof features === "object" && features !== null && name in features) {
    const value: unknown = (features as Record<string, unknown>)[name];
    if (typeof value === "boolean") return value;
  }
  return PLATFORM_SETTINGS_DEFAULTS.features[name];
}

/** P2. Read straight from the collection: nothing here may create or change the settings document. */
async function checkSettings(mode: ProductionSeedMode, warnings: string[]): Promise<IntegrityCheck> {
  const name = "Show demo data is off";
  const stored = await PlatformSettingsModel.collection.findOne({ key: PLATFORM_SETTINGS_KEY });
  if (!stored) return check(name, false, "There is no platform settings document yet. Run pnpm db:init first.");
  const features: unknown = stored.features;
  const problems: string[] = [];
  if (booleanSetting(features, "demoMode")) problems.push("Show demo data is on: turn it off in Admin > Settings until the seed has finished and passed its checks");
  if (booleanSetting(features, "showcaseLogins")) {
    if (mode === "production") problems.push("Showcase sign-ins is on: turn it off in Admin > Settings (production has no sample sign-in accounts)");
    else warnings.push("Showcase sign-ins is on. The production seed creates no sample sign-in accounts; keep it off on production.");
  }
  return problems.length === 0
    ? check(name, true, "Show demo data and Showcase sign-ins are off, so nothing is shown before the checks pass.")
    : check(name, false, `${problems.join("; ")}.`);
}

/** P3. */
async function checkTaxonomy(): Promise<{ check: IntegrityCheck; taxonomy: Taxonomy | null; digest: string | null }> {
  try {
    const taxonomy = await loadTaxonomy();
    const skills = taxonomy.categories.reduce((sum, category) => sum + category.skills.length, 0);
    return {
      check: check("The taxonomy is ready", true, `${pluralize(taxonomy.categories.length, "category", "categories")} with ${pluralize(skills, "skill")}.`),
      taxonomy,
      digest: taxonomyDigest(taxonomy),
    };
  } catch (error) {
    return { check: check("The taxonomy is ready", false, messageOf(error)), taxonomy: null, digest: null };
  }
}

/** P4. Only the production batch's records may exist: no development batch and no other demo record. */
async function checkDemoState(mode: ProductionSeedMode, live: BatchRecord | null): Promise<IntegrityCheck> {
  const problems: string[] = [];
  const others = await DemoMetadataModel.find({ profile: { $ne: PRODUCTION_BATCH_PROFILE }, status: { $in: ["SEEDING", "COMPLETE"] } })
    .select({ batchId: 1, status: 1 })
    .lean();
  for (const batch of others) problems.push(`development batch ${batch.batchId} is ${batch.status}`);
  for (const entry of DEMO_COLLECTIONS) {
    const collection = entry.model.collection;
    const batchIds: unknown[] = await collection.distinct("demoBatchId", { isDemo: true, demoBatchId: { $nin: [null, ""] } });
    for (const batchId of batchIds) if (batchId !== live?.batchId) problems.push(`demo ${entry.name} carry batch ${String(batchId)}`);
    const unbatched = await collection.countDocuments({ isDemo: true, demoBatchId: { $in: [null, ""] } });
    if (unbatched > 0) problems.push(`${unbatched} demo ${entry.name} carry no batch id`);
  }
  if (problems.length === 0) return check("No other demo data", true, "The database holds no development demo data, so the sample marketplace stays one batch.");
  const advice = mode === "production" ? "A production database must hold no other demo data: stop and ask the owner." : "Run pnpm demo:reset on this local database first.";
  return check("No other demo data", false, `${problems.slice(0, EXAMPLES).join("; ")}${problems.length > EXAMPLES ? ` (and ${problems.length - EXAMPLES} more)` : ""}. ${advice}`);
}

/** P5. */
async function checkDemoDomain(): Promise<IntegrityCheck> {
  const suffix = `@${DEMO_EMAIL_DOMAIN}`;
  const real = await UserModel.collection.countDocuments({ isDemo: { $ne: true }, email: { $regex: `${suffix.replace(/\./g, "\\.")}$`, $options: "i" } });
  return real === 0
    ? check("No real account uses the sample email domain", true, `Sample accounts use ${suffix}; no real account does.`)
    : check("No real account uses the sample email domain", false, `${pluralize(real, "real account")} use ${suffix}. Stop and ask the owner: the seed never changes real accounts.`);
}

/** P6. */
async function checkLabelledReal(): Promise<IntegrityCheck> {
  const problems: string[] = [];
  for (const entry of DEMO_COLLECTIONS) {
    const count = await entry.model.collection.countDocuments({ isDemo: { $ne: true }, demoBatchId: { $nin: [null, ""] } });
    if (count > 0) problems.push(`${count} real ${entry.name}`);
  }
  return problems.length === 0
    ? check("No real record carries a demo batch id", true, "Real records carry no batch id, so the batch stays separate from them.")
    : check("No real record carries a demo batch id", false, `${problems.join(", ")} carry a demo batch id. Stop and ask the owner: the seed never changes real records.`);
}

/** P7. The actor must be an active, real, not deleted super admin. */
async function checkActor(email: string): Promise<{ check: IntegrityCheck; actor: Actor | null }> {
  const name = "The actor is an active super admin";
  const normalized = email.trim().toLowerCase();
  const user = await UserModel.findOne({ email: normalized }).select({ role: 1, status: 1, isDemo: 1, deletedAt: 1 }).lean();
  const problem = !user
    ? "no account uses that email"
    : user.isDemo
      ? "it is a demo account"
      : user.deletedAt
        ? "the account is deleted"
        : user.role !== "SUPER_ADMIN"
          ? "the account is not a super admin"
          : user.status !== "ACTIVE"
            ? "the account is not active"
            : null;
  if (!user || problem) return { check: check(name, false, `--actor ${normalized}: ${problem ?? "not found"}. Name an active super admin.`), actor: null };
  return { check: check(name, true, `${normalized} (recorded as the batch's creator and in the audit log).`), actor: { id: user._id.toHexString() } };
}

async function runPreflight(mode: ProductionSeedMode, live: BatchRecord | null, actorEmail: string | undefined): Promise<Preflight> {
  const warnings: string[] = [];
  const indexes = await checkIndexes();
  const settings = await checkSettings(mode, warnings);
  const taxonomy = await checkTaxonomy();
  const checks = [indexes, settings, taxonomy.check, await checkDemoState(mode, live), await checkDemoDomain(), await checkLabelledReal()];
  let actor: Actor | null = null;
  if (actorEmail !== undefined) {
    const resolved = await checkActor(actorEmail);
    checks.push(resolved.check);
    actor = resolved.actor;
  }
  return { checks, warnings, taxonomy: taxonomy.taxonomy, taxonomyDigest: taxonomy.digest, actor };
}

function refuseFailed(checks: IntegrityCheck[], what: string): void {
  const failed = checks.filter((entry) => !entry.passed);
  if (failed.length > 0) {
    throw new ProductionSeedRefusedError(`The production seed ${what} (nothing was written). ${failed.map((entry) => `${entry.name}: ${entry.details}`).join(" ")}`, checks);
  }
}

/** A resumed batch keeps its seed, anchor and quantities. */
function resumeProblems(batch: BatchRecord, options: ProductionSeedOptions, quantities: SeedQuantities): string[] {
  const problems: string[] = [];
  if (options.seed !== undefined && options.seed !== batch.seed) problems.push(`batch ${batch.batchId} uses seed ${batch.seed}: omit --seed or pass --seed ${batch.seed}`);
  if (!batch.anchorAt) problems.push(`batch ${batch.batchId} has no anchor recorded`);
  else if (options.anchor !== undefined && options.anchor.getTime() !== batch.anchorAt.getTime()) {
    problems.push(`batch ${batch.batchId} is anchored at ${batch.anchorAt.toISOString()}: omit --anchor or pass that moment`);
  }
  if (!sameQuantities(batch.quantities, quantities)) problems.push(`batch ${batch.batchId} recorded other quantities than this release seeds: stop and ask the owner`);
  return problems;
}

function resumeCheck(batch: BatchRecord, options: ProductionSeedOptions, quantities: SeedQuantities): IntegrityCheck {
  const problems = resumeProblems(batch, options, quantities);
  return problems.length === 0
    ? check("The batch can be resumed", true, `Batch ${batch.batchId} (${batch.status}, ${pluralize(batch.attempts ?? 0, "attempt")} so far) keeps its seed ${batch.seed}, anchor and quantities.`)
    : check("The batch can be resumed", false, `${problems.join("; ")}.`);
}

// --- Build and collisions (read-only) ----------------------------------------

async function buildWorld(batchId: string, seed: number, anchor: Date, quantities: SeedQuantities, taxonomy: Taxonomy): Promise<ProductionWorld> {
  const { taken, takenSlugs } = await loadTakenIdentifiers({ excludeBatchId: batchId });
  return buildProductionWorld({ seed, batchId, anchor, quantities, taxonomy, taken, takenSlugs });
}

function chunks<T>(items: readonly T[], size = ID_CHUNK): T[][] {
  const result: T[][] = [];
  for (let from = 0; from < items.length; from += size) result.push(items.slice(from, from + size));
  return result;
}

/** Records outside the batch that the world would collide with (empty when there are none). */
async function findCollisions(documents: DemoDocuments, batchId: string): Promise<string[]> {
  const problems: string[] = [];
  const outside = { demoBatchId: { $ne: batchId } };
  const emails = documents.users.map((user) => user.email);
  const usernames = documents.users.flatMap((user) => (user.username ? [user.username] : []));
  for (const part of chunks(emails)) {
    const rows = await UserModel.collection.find({ email: { $in: part }, ...outside }, { projection: { _id: 1 } }).limit(EXAMPLES).toArray();
    for (const row of rows) problems.push(`account ${String(row._id)} already uses a sample email`);
  }
  for (const part of chunks(usernames)) {
    const rows = await UserModel.collection.find({ username: { $in: part }, ...outside }, { projection: { _id: 1 } }).limit(EXAMPLES).toArray();
    for (const row of rows) problems.push(`account ${String(row._id)} already uses a sample username`);
  }
  for (const part of chunks(documents.jobs.map((job) => job.slug))) {
    const rows = await JobModel.collection.find({ slug: { $in: part }, ...outside }, { projection: { _id: 1 } }).limit(EXAMPLES).toArray();
    for (const row of rows) problems.push(`job ${String(row._id)} already uses a sample slug`);
  }
  const companies = documents.clientProfiles.flatMap((profile) => (profile.companyName ? [profile.companyName] : []));
  for (const part of chunks(companies)) {
    const rows = await ClientProfileModel.collection.find({ companyName: { $in: part }, isDemo: { $ne: true } }, { projection: { _id: 1 } }).limit(EXAMPLES).toArray();
    for (const row of rows) problems.push(`real client profile ${String(row._id)} already uses a sample company name`);
  }
  for (const name of DEMO_DOCUMENT_ORDER) {
    const collection = DOCUMENT_MODELS[name].collection;
    for (const part of chunks(documents[name].map((document) => document._id))) {
      const rows = await collection
        .find({ _id: { $in: part }, $or: [{ isDemo: { $ne: true } }, outside] }, { projection: { _id: 1 } })
        .limit(EXAMPLES)
        .toArray();
      for (const row of rows) problems.push(`${name} record ${String(row._id)} outside the batch has a sample record's id`);
    }
  }
  return problems;
}

function collisionCheck(problems: string[]): IntegrityCheck {
  return problems.length === 0
    ? check("No collisions with existing records", true, "No account, job, client profile or record outside the batch uses a sample email, username, slug, company name or id.")
    : check("No collisions with existing records", false, `${problems.slice(0, EXAMPLES).join("; ")}${problems.length > EXAMPLES ? ` (and ${problems.length - EXAMPLES} more)` : ""}. Nothing outside the batch is ever changed.`);
}

/** Documents carrying the batch id now, per collection (every demo-capable collection). */
async function storedCounts(batchId: string, filter: Record<string, unknown> = {}): Promise<Record<string, number>> {
  const entries = await Promise.all(
    DEMO_COLLECTIONS.map(async (entry) => [entry.name, await entry.model.collection.countDocuments({ ...filter, demoBatchId: batchId })] as const),
  );
  return Object.fromEntries(entries);
}

function digestCheck(
  batch: BatchRecord,
  digest: string,
  currentTaxonomyDigest: string | null,
  stored: number,
): { check: IntegrityCheck; matches: boolean | null } {
  const name = "The world matches the first attempt";
  if (!batch.worldDigest) return { check: check(name, true, "No world was recorded yet; this attempt records it."), matches: null };
  if (batch.worldDigest === digest) return { check: check(name, true, "The rebuilt world is the one the first attempt started writing."), matches: true };
  if (stored === 0) return { check: check(name, true, "The rebuilt world differs, but nothing of the batch is stored yet, so this attempt records the new world."), matches: false };
  const taxonomy =
    !batch.taxonomyDigest || !currentTaxonomyDigest
      ? "the first attempt's taxonomy was not recorded"
      : batch.taxonomyDigest === currentTaxonomyDigest
        ? "the categories and skills are unchanged"
        : "the categories or skills changed since";
  return {
    check: check(
      name,
      false,
      `The rebuilt world differs from the one the first attempt started writing (${pluralize(stored, "record")} stored; ${taxonomy}). ` +
        "It changes with the release, the categories and skills, and real records that took a sample email, username, slug or company name. " +
        "Nothing was deleted. Run the first attempt's release again with the same categories and skills; if it still differs, stop and ask the owner.",
    ),
    matches: false,
  };
}

// --- The batch record (every change filtered on the claim) --------------------

async function claim(live: BatchRecord | null, input: { seed: number; anchor: Date; quantities: SeedQuantities; actor: Actor }): Promise<Claim> {
  const claimToken = randomBytes(16).toString("hex");
  const now = new Date();
  const progress = { stage: "Starting", completed: 0, total: 0 };
  try {
    if (!live) {
      const created = await DemoMetadataModel.create({
        batchId: newProductionBatchId(now),
        seed: input.seed,
        kind: "SEED",
        profile: PRODUCTION_BATCH_PROFILE,
        status: "SEEDING",
        counts: {},
        startedAt: now,
        createdBy: new mongoose.Types.ObjectId(input.actor.id),
        quantities: { ...input.quantities },
        anchorAt: input.anchor,
        lock: DEMO_BATCH_LOCK,
        claimToken,
        attempts: 1,
        progress,
        heartbeatAt: now,
      });
      return { batch: created.toObject<BatchRecord>(), claimToken, resumed: false };
    }
    const filter =
      live.status === "FAILED"
        ? { _id: live._id, status: "FAILED" as const }
        : // A stalled run: take over only if nobody else did since it was read.
          { _id: live._id, status: "SEEDING" as const, heartbeatAt: live.heartbeatAt ?? null, claimToken: live.claimToken ?? null };
    const resumed = await DemoMetadataModel.findOneAndUpdate(
      { ...filter, profile: PRODUCTION_BATCH_PROFILE },
      { $set: { status: "SEEDING", lock: DEMO_BATCH_LOCK, claimToken, heartbeatAt: now, finishedAt: null, error: null, progress }, $inc: { attempts: 1 } },
      { returnDocument: "after" },
    ).lean<BatchRecord>();
    if (!resumed) throw new ProductionSeedBusyError(live.batchId);
    return { batch: resumed, claimToken, resumed: true };
  } catch (error) {
    // The unique lock index: another run (or a development batch) holds the lock.
    if (isDuplicateKey(error)) throw new ProductionSeedBusyError(live?.batchId ?? "(new)");
    throw error;
  }
}

async function updateClaimed(claimed: Claim, set: Record<string, unknown>): Promise<void> {
  const result = await DemoMetadataModel.updateOne(
    { batchId: claimed.batch.batchId, status: "SEEDING", claimToken: claimed.claimToken },
    { $set: { ...set, heartbeatAt: new Date() } },
  );
  if (result.matchedCount === 0) throw new SupersededError(claimed.batch.batchId);
}

function heartbeat(claimed: Claim, progress: DemoProgress): Promise<void> {
  return updateClaimed(claimed, { progress: { stage: progress.stage.slice(0, 120), completed: progress.completed, total: progress.total } });
}

async function productionComplete(claimed: Claim, counts: Record<string, number>): Promise<void> {
  const now = new Date();
  const result = await DemoMetadataModel.updateOne(
    { batchId: claimed.batch.batchId, status: "SEEDING", claimToken: claimed.claimToken },
    { $set: { status: "COMPLETE", counts, finishedAt: now, lock: null, progress: null, heartbeatAt: now, error: null } },
  );
  if (result.matchedCount === 0) throw new SupersededError(claimed.batch.batchId);
}

/** Marks the claimed batch FAILED (only its own record; its documents stay for the next run to resume). */
async function productionFail(claimed: Claim, error: unknown): Promise<void> {
  try {
    await DemoMetadataModel.updateOne(
      { batchId: claimed.batch.batchId, status: "SEEDING", claimToken: claimed.claimToken },
      { $set: { status: "FAILED", lock: null, finishedAt: new Date(), progress: null, error: messageOf(error).slice(0, LIMITS.demo.errorMax) } },
    );
  } catch (updateError) {
    logger.error("demo.production_seed_fail_update_failed", { batchId: claimed.batch.batchId, error: updateError });
  }
}

// --- Commands ----------------------------------------------------------------

function alreadySeededWarnings(batch: BatchRecord, options: ProductionSeedOptions): string[] {
  const warnings: string[] = [];
  if (options.seed !== undefined && options.seed !== batch.seed) warnings.push(`--seed ${options.seed} is ignored: batch ${batch.batchId} is complete with seed ${batch.seed}.`);
  if (options.anchor !== undefined && batch.anchorAt && options.anchor.getTime() !== batch.anchorAt.getTime()) {
    warnings.push(`--anchor is ignored: batch ${batch.batchId} is complete, anchored at ${batch.anchorAt.toISOString()}.`);
  }
  return warnings;
}

/**
 * Dry run: everything a real run checks before it writes, plus the world
 * built in memory and the collision checks. Writes nothing. Throws
 * ProductionSeedRefusedError when a real run would refuse (with every check),
 * ProductionSeedBusyError while another run writes.
 */
export async function planProductionSeed(options: ProductionSeedOptions): Promise<ProductionSeedPlan> {
  const target = await begin(options);
  const quantities = expectedQuantities(options);
  const live = await liveProductionBatch();
  if (live?.status === "COMPLETE") {
    return {
      target,
      status: "already-seeded",
      batch: summary(live),
      seed: live.seed,
      anchorAt: (live.anchorAt ?? live.startedAt).toISOString(),
      attempt: live.attempts ?? 0,
      planned: { ...(live.counts ?? {}) },
      stored: await storedCounts(live.batchId, { isDemo: true }),
      digest: live.worldDigest ?? null,
      digestMatches: null,
      checks: [],
      warnings: alreadySeededWarnings(live, options),
    };
  }
  if (live && live.status === "SEEDING" && !isStale(live)) throw new ProductionSeedBusyError(live.batchId);
  const fresh = live ? null : newBatchParameters(options);

  const preflight = await runPreflight(target.mode, live, options.actorEmail);
  const checks = [...preflight.checks];
  if (live) checks.push(resumeCheck(live, options, quantities));
  refuseFailed(checks, "would refuse to start");
  if (!preflight.taxonomy) throw new ProductionSeedRefusedError("The taxonomy could not be read.", checks);

  const batchId = live?.batchId ?? newProductionBatchId(new Date());
  const seed = live?.seed ?? fresh?.seed ?? env().DEMO_SEED;
  const anchor = live?.anchorAt ?? fresh?.anchor ?? new Date();
  const world = await buildWorld(batchId, seed, anchor, quantities, preflight.taxonomy);
  const stored = live ? await storedCounts(batchId) : Object.fromEntries(DEMO_COLLECTIONS.map((entry) => [entry.name, 0]));
  checks.push(collisionCheck(await findCollisions(world.documents, batchId)));
  let digestMatches: boolean | null = null;
  if (live) {
    const compared = digestCheck(live, world.digest, preflight.taxonomyDigest, total(stored));
    checks.push(compared.check);
    digestMatches = compared.matches;
  }
  refuseFailed(checks, "would fail");
  return {
    target,
    status: live ? "would-resume" : "would-create",
    batch: live ? summary(live) : null,
    seed,
    anchorAt: anchor.toISOString(),
    attempt: (live?.attempts ?? 0) + 1,
    planned: world.planned,
    stored,
    digest: world.digest,
    digestMatches,
    checks,
    warnings: preflight.warnings,
  };
}

/** Counts of the batch stored now against the world (zero for collections the world does not write). */
function countsCheck(stored: Record<string, number>, planned: Record<string, number>): IntegrityCheck {
  const problems = DEMO_COLLECTIONS.flatMap((entry) => {
    const expected = planned[entry.name] ?? 0;
    const actual = stored[entry.name] ?? 0;
    return actual === expected ? [] : [`${entry.name}: ${actual} stored, ${expected} planned`];
  });
  return problems.length === 0
    ? check("Every planned record is stored", true, `${pluralize(total(planned), "sample record")} stored, exactly as planned, and nothing else carries the batch id.`)
    : check("Every planned record is stored", false, `${problems.join("; ")}.`);
}

/**
 * `--yes`: seed (or resume) the production batch. Returns "already-seeded"
 * without writing when the batch is complete. Throws
 * ProductionSeedRefusedError before claiming anything, ProductionSeedBusyError
 * while another run writes, ProductionSeedFailedError when the run failed
 * after it claimed the batch (then FAILED; nothing deleted).
 */
export async function runProductionSeed(options: ProductionSeedOptions & { actorEmail: string }): Promise<ProductionSeedReport> {
  const started = Date.now();
  const target = await begin(options);
  const quantities = expectedQuantities(options);
  const actorCheck = await checkActor(options.actorEmail);
  if (!actorCheck.actor) {
    throw new ProductionSeedRefusedError(`The production seed refused to start (nothing was written). ${actorCheck.check.name}: ${actorCheck.check.details}`, [actorCheck.check]);
  }
  const actor = actorCheck.actor;

  const live = await liveProductionBatch();
  if (live?.status === "COMPLETE") {
    return {
      target,
      status: "already-seeded",
      resumed: false,
      batchId: live.batchId,
      attempt: live.attempts ?? 0,
      seed: live.seed,
      anchorAt: (live.anchorAt ?? live.startedAt).toISOString(),
      planned: { ...(live.counts ?? {}) },
      inserted: {},
      skipped: {},
      digest: live.worldDigest ?? null,
      checks: [],
      warnings: alreadySeededWarnings(live, options),
      durationMs: Date.now() - started,
    };
  }
  if (live && live.status === "SEEDING" && !isStale(live)) throw new ProductionSeedBusyError(live.batchId);
  const fresh = live ? null : newBatchParameters(options);

  const preflight = await runPreflight(target.mode, live, undefined);
  const checks = [...preflight.checks, actorCheck.check];
  if (live) checks.push(resumeCheck(live, options, quantities));
  refuseFailed(checks, "refused to start");
  const taxonomy = preflight.taxonomy;
  if (!taxonomy || !preflight.taxonomyDigest) throw new ProductionSeedRefusedError("The taxonomy could not be read.", checks);

  const claimed = await claim(live, {
    seed: live?.seed ?? fresh?.seed ?? env().DEMO_SEED,
    anchor: live?.anchorAt ?? fresh?.anchor ?? new Date(),
    quantities,
    actor,
  });
  const { batch } = claimed;
  const batchId = batch.batchId;
  const attempt = batch.attempts ?? 1;
  const anchor = batch.anchorAt ?? batch.startedAt;
  logger.info("demo.production_seed_started", { batchId, mode: target.mode, attempt, resumed: claimed.resumed });
  const progress = async (step: DemoProgress) => {
    options.onProgress?.(step);
    await heartbeat(claimed, step);
  };

  try {
    await progress({ stage: "Building the sample marketplace", completed: 0, total: 0 });
    const world = await buildWorld(batchId, batch.seed, anchor, quantities, taxonomy);
    const before = await storedCounts(batchId);
    const digest = digestCheck(batch, world.digest, preflight.taxonomyDigest, total(before));
    checks.push(digest.check);
    if (!digest.check.passed) throw new ProductionSeedFailedError(batchId, digest.check.details, checks);
    if (digest.matches !== true) await updateClaimed(claimed, { worldDigest: world.digest, taxonomyDigest: preflight.taxonomyDigest });

    await progress({ stage: "Checking for collisions", completed: 0, total: 0 });
    const collisions = collisionCheck(await findCollisions(world.documents, batchId));
    checks.push(collisions);
    if (!collisions.passed) throw new ProductionSeedFailedError(batchId, `The sample world collides with existing records: ${collisions.details}`, checks);

    const interruptAfter = options.test?.interruptAfterDocuments;
    const written: WriteReport = await writeDocuments(
      world.documents,
      async (step) => {
        await progress(step);
        if (interruptAfter !== undefined && step.completed >= interruptAfter) {
          throw options.test?.interruptAs === "crash" ? new SimulatedCrashError() : new Error("Interrupted by the test hook after writing part of the batch.");
        }
      },
      { skipExisting: true },
    );

    await progress({ stage: "Checking the records", completed: 0, total: 0 });
    const counts = countsCheck(await storedCounts(batchId, { isDemo: true }), world.planned);
    checks.push(counts);
    if (!counts.passed) throw new ProductionSeedFailedError(batchId, `The stored records do not match the plan: ${counts.details}`, checks);

    await progress({ stage: "Running the integrity checks", completed: 0, total: 0 });
    const integrity = await runVerify();
    checks.push(...integrity.checks);
    if (!integrity.ok) {
      const failed = integrity.checks.filter((entry) => !entry.passed).map((entry) => entry.name);
      throw new ProductionSeedFailedError(batchId, `Integrity checks failed: ${failed.join("; ")}. Nothing was deleted.`, checks);
    }
    await heartbeat(claimed, { stage: "Finishing", completed: 0, total: 0 });
    await productionComplete(claimed, world.planned);

    const durationMs = Date.now() - started;
    const inserted = total(written.inserted);
    const skipped = total(written.skipped);
    await auditDemoOperation(actor.id, "demo.production_seed", batchId, {
      mode: target.mode,
      seed: batch.seed,
      anchorAt: anchor.toISOString(),
      total: total(world.planned),
      counts: world.planned,
      inserted,
      skipped,
      attempt,
      resumed: claimed.resumed,
      worldDigest: world.digest,
      durationMs,
    });
    invalidateDemoDependentCaches();
    logger.info("demo.production_seed_completed", { batchId, attempt, inserted, skipped, durationMs });
    return {
      target,
      status: "seeded",
      resumed: claimed.resumed,
      batchId,
      attempt,
      seed: batch.seed,
      anchorAt: anchor.toISOString(),
      planned: world.planned,
      inserted: written.inserted,
      skipped: written.skipped,
      digest: world.digest,
      checks,
      warnings: preflight.warnings,
      durationMs,
    };
  } catch (error) {
    if (error instanceof SimulatedCrashError) throw error;
    logger.error("demo.production_seed_failed", { batchId, attempt, error });
    if (error instanceof SupersededError) throw new ProductionSeedFailedError(batchId, error.message, checks);
    await productionFail(claimed, error);
    await auditDemoOperation(actor.id, "demo.production_seed_failed", batchId, { mode: target.mode, attempt, reason: messageOf(error).slice(0, 500) });
    if (error instanceof ProductionSeedFailedError) throw error;
    throw new ProductionSeedFailedError(batchId, `${messageOf(error)} The batch is marked FAILED and nothing was deleted; run the same command again to resume.`, checks);
  }
}

/** `--verify-only`: the batch, its stored counts and every integrity check. Writes nothing. */
export async function verifyProductionSeed(options: Pick<ProductionSeedOptions, "confirmDatabase">): Promise<ProductionVerifyReport> {
  const target = await begin(options);
  const live = await liveProductionBatch();
  if (!live) {
    return {
      target,
      batch: null,
      ok: false,
      stored: {},
      checks: [check("The production sample batch is complete", false, "There is no production sample batch yet. Seed it first.")],
    };
  }
  const stored = await storedCounts(live.batchId, { isDemo: true });
  const checks: IntegrityCheck[] = [
    live.status === "COMPLETE"
      ? check("The production sample batch is complete", true, `Batch ${live.batchId} finished after ${pluralize(live.attempts ?? 0, "attempt")}.`)
      : check("The production sample batch is complete", false, `Batch ${live.batchId} is ${live.status}${live.error ? `: ${live.error}` : ""}. Run the seed again to resume it.`),
  ];
  if (live.status === "COMPLETE") checks.push(countsCheck(stored, live.counts ?? {}));
  const integrity = await runVerify();
  checks.push(...integrity.checks);
  return { target, batch: summary(live), ok: checks.every((entry) => entry.passed), stored, checks };
}
