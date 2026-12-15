import "server-only";
import type { ClientSession } from "mongoose";
import {
  applySettingsPatch,
  PLATFORM_SETTINGS_DEFAULTS,
  platformSettingsPatchSchema,
  validateSettingsConsistency,
  type PlatformSettingsPatchInput,
  type PlatformSettingsValues,
} from "@/lib/domain/platform-settings";
import { zodFieldErrors } from "@/lib/validation/common";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import { deleteShowcaseSessions } from "@/server/auth/showcase-sessions";
import type { Actor } from "@/server/auth/viewer";
import { invalidateCache, memoizeWithTtl } from "@/server/cache";
import { env } from "@/lib/env";
import { connectDB } from "@/server/db/connect";
import { readDatabaseEnvironmentMarker } from "@/server/db/safety";
import { isObjectIdString, toIdOrNull, toIsoOrNull, toObjectId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, ValidationError } from "@/server/errors";
import { DemoMetadataModel, PRODUCTION_BATCH_PROFILE } from "@/server/models/demo-metadata";
import {
  PLATFORM_SETTINGS_KEY,
  PlatformSettingsModel,
  type PlatformSettingsAttrs,
} from "@/server/models/platform-settings";
import type { PlatformSettingsDTO, SettingsChange } from "./types";

export type { PlatformSettingsDTO, SettingsChange } from "./types";

/**
 * Platform settings (docs/ARCHITECTURE.md §8): one document, key "global".
 *
 * - `getPlatformSettings()` is cached for 15 seconds per server instance and
 *   creates the document with the §8 defaults the first time it is read.
 * - `updatePlatformSettings()` is SUPER_ADMIN only (`admin.settings.manage`),
 *   validates the patch with the same schema as the admin form, uses `version`
 *   for optimistic concurrency, audits the change and clears the cache.
 *   Turning `features.showcaseLogins` off also deletes every session of the
 *   showcase accounts in the same transaction (§17). On a database marked
 *   production, `features.demoMode` turns on only once the production
 *   marketplace seed has finished a batch (owner decision 2026-12-15).
 */

const CACHE_KEY = "settings:platform";
const CACHE_TTL_MS = 15_000;

const STALE_VERSION_MESSAGE =
  "Someone else changed the settings while you were editing. Reload to see the latest values, then try again.";

type LeanSettings = LeanDocument<PlatformSettingsAttrs>;

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

function deepFreeze<T>(value: T): T {
  if (isPlainRecord(value)) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}

/** Stored values merged over the defaults, so fields added later always have a value. */
function settingsValues(doc: LeanSettings): PlatformSettingsValues {
  const defaults = PLATFORM_SETTINGS_DEFAULTS;
  return {
    pricing: { ...defaults.pricing, ...doc.pricing },
    plans: {
      member: { ...defaults.plans.member, ...doc.plans?.member },
    },
    features: { ...defaults.features, ...doc.features },
    billing: { ...defaults.billing, ...doc.billing },
    support: { ...defaults.support, ...doc.support },
    legal: { ...defaults.legal, ...doc.legal },
  };
}

function toSettingsDTO(doc: LeanSettings): PlatformSettingsDTO {
  return deepFreeze({
    ...settingsValues(doc),
    version: doc.version,
    updatedAt: toIsoOrNull(doc.updatedAt),
    updatedBy: toIdOrNull(doc.updatedBy),
  });
}

/** Leaf-by-leaf differences, keyed by dotted path ("pricing.monthly"). */
function diffSettings(before: PlatformSettingsValues, after: PlatformSettingsValues): Record<string, SettingsChange> {
  const changes: Record<string, SettingsChange> = {};
  const walk = (from: unknown, to: unknown, path: string) => {
    if (isPlainRecord(from) && isPlainRecord(to)) {
      for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
        walk(from[key], to[key], path ? `${path}.${key}` : key);
      }
      return;
    }
    if (!Object.is(from, to)) changes[path] = { from: from ?? null, to: to ?? null };
  };
  walk(before, after, "");
  return changes;
}

async function readSettingsDocument(session: ClientSession | null = null): Promise<LeanSettings | null> {
  return PlatformSettingsModel.findOne({ key: PLATFORM_SETTINGS_KEY }).session(session).lean<LeanSettings>();
}

/**
 * `features.demoMode` for a settings document created now: off when a
 * production server creates it or the database is marked production (`pnpm
 * db:init --allow-remote` marks it first), so a production database never
 * starts with "Show demo data" on (§17, §27); the §8 default (on) elsewhere.
 */
async function initialDemoMode(): Promise<boolean> {
  const settings = env();
  if (settings.NODE_ENV === "production" && !settings.FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION) return false;
  return (await readDatabaseEnvironmentMarker()) !== "production" && PLATFORM_SETTINGS_DEFAULTS.features.demoMode;
}

/**
 * Create the "global" document with the §8 defaults when it is missing (demo
 * mode off on production, `initialDemoMode`). Safe when several processes
 * call it at once (upsert on the unique key). Used by the getters and by
 * `pnpm db:init`.
 */
export async function ensurePlatformSettingsDocument(): Promise<{ created: boolean; demoMode: boolean | null }> {
  await connectDB();
  if (await PlatformSettingsModel.exists({ key: PLATFORM_SETTINGS_KEY })) return { created: false, demoMode: null };
  const demoMode = await initialDemoMode();
  try {
    const result = await PlatformSettingsModel.updateOne(
      { key: PLATFORM_SETTINGS_KEY },
      { $setOnInsert: { key: PLATFORM_SETTINGS_KEY, "features.demoMode": demoMode } },
      { upsert: true, setDefaultsOnInsert: true },
    );
    const created = result.upsertedCount > 0;
    return { created, demoMode: created ? demoMode : null };
  } catch (error) {
    // Another process created it between our check and the upsert.
    if (isDuplicateKeyError(error)) return { created: false, demoMode: null };
    throw error;
  }
}

/**
 * One-time cleanup for databases created before §18 (run by `pnpm db:init`):
 * removes the retired `plans.free` / `plans.premium` limits and stores the
 * member limit defaults where they are missing. Values in effect do not change
 * (the old keys were already ignored), so `version` stays the same. Uses the
 * raw collection because Mongoose drops paths that are not in the schema.
 */
export async function removeRetiredPlanSettings(): Promise<{ retiredPlansRemoved: boolean; memberLimitsAdded: boolean }> {
  await connectDB();
  const collection = PlatformSettingsModel.collection;
  const removed = await collection.updateOne(
    { key: PLATFORM_SETTINGS_KEY, $or: [{ "plans.free": { $exists: true } }, { "plans.premium": { $exists: true } }] },
    { $unset: { "plans.free": "", "plans.premium": "" } },
  );
  const added = await collection.updateOne(
    { key: PLATFORM_SETTINGS_KEY, "plans.member": { $exists: false } },
    { $set: { "plans.member": { ...PLATFORM_SETTINGS_DEFAULTS.plans.member } } },
  );
  if (removed.modifiedCount > 0 || added.modifiedCount > 0) invalidatePlatformSettingsCache();
  return { retiredPlansRemoved: removed.modifiedCount > 0, memberLimitsAdded: added.modifiedCount > 0 };
}

async function loadPlatformSettings(): Promise<PlatformSettingsDTO> {
  await connectDB();
  let doc = await readSettingsDocument();
  if (!doc) {
    await ensurePlatformSettingsDocument();
    doc = await readSettingsDocument();
  }
  if (!doc) throw new Error("Platform settings document is missing right after it was created.");
  return toSettingsDTO(doc);
}

/** Current platform settings (cached 15 s per server instance; never mutate the result). */
export function getPlatformSettings(): Promise<PlatformSettingsDTO> {
  return memoizeWithTtl(CACHE_KEY, CACHE_TTL_MS, loadPlatformSettings);
}

/** Drop the cached settings on this server instance (other instances refresh within the TTL). */
export function invalidatePlatformSettingsCache(): void {
  invalidateCache("settings:*");
}

export const SAMPLE_MARKETPLACE_NOT_SEEDED_MESSAGE =
  "Show demo data stays off on this production database until the sample marketplace is seeded: the operator runs pnpm marketplace:seed-production first, then waits at least 60 seconds.";

export const SAMPLE_MARKETPLACE_JUST_SEEDED_MESSAGE =
  "The sample marketplace finished seeding less than a minute ago. Wait a minute, so every server shows the sample notices along with it, then turn on Show demo data.";

/** How long a server may keep reporting "no demo data" (the `hasDemoData` cache in ./demo.ts). */
const DEMO_DATA_PRESENCE_TTL_MS = 60_000;

/**
 * On a database marked production, "Show demo data" shows the sample
 * marketplace of the production seed (owner decision 2026-12-15), so it
 * turns on only once `pnpm marketplace:seed-production` has finished a batch
 * there, and a minute after that, when every server instance knows the batch
 * exists and shows the sample notices with the sample records. Other
 * databases are unchanged.
 */
async function assertSampleMarketplaceSeeded(session: ClientSession | null): Promise<void> {
  if ((await readDatabaseEnvironmentMarker()) !== "production") return;
  const batch = await DemoMetadataModel.findOne({ profile: PRODUCTION_BATCH_PROFILE, status: "COMPLETE" })
    .sort({ finishedAt: 1 })
    .select({ finishedAt: 1 })
    .session(session)
    .lean();
  if (!batch) {
    throw new ValidationError(SAMPLE_MARKETPLACE_NOT_SEEDED_MESSAGE, {
      "features.demoMode": ["Seed the sample marketplace first (pnpm marketplace:seed-production)."],
    });
  }
  if (Date.now() - (batch.finishedAt?.getTime() ?? 0) < DEMO_DATA_PRESENCE_TTL_MS) {
    throw new ValidationError(SAMPLE_MARKETPLACE_JUST_SEEDED_MESSAGE, { "features.demoMode": ["Wait a minute after seeding, then try again."] });
  }
}

/**
 * Apply a partial update. `expectedVersion` is the `version` the editor
 * loaded; if the settings changed since, nothing is written and a
 * ConflictError asks the admin to reload. A patch that changes nothing
 * returns the current settings without a new version or audit entry.
 *
 * Throws ForbiddenError (not SUPER_ADMIN), ValidationError (field errors keyed
 * by dotted path, including cross-field rules; turning "Show demo data" on
 * before the production database's sample marketplace is seeded) or
 * ConflictError.
 */
export async function updatePlatformSettings(
  actor: Actor,
  patch: PlatformSettingsPatchInput,
  expectedVersion: number,
): Promise<PlatformSettingsDTO> {
  if (!can(actor.role, "admin.settings.manage")) {
    throw new ForbiddenError("Only a super admin can change platform settings.");
  }
  const parsed = platformSettingsPatchSchema.safeParse(patch);
  if (!parsed.success) throw new ValidationError(undefined, zodFieldErrors(parsed.error));
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw new ValidationError("Reload the settings page and try again.", {
      version: ["The settings version is missing or invalid."],
    });
  }

  await ensurePlatformSettingsDocument();
  const updated = await withTransaction(async (session) => {
    const current = await readSettingsDocument(session);
    if (!current || current.version !== expectedVersion) throw new ConflictError(STALE_VERSION_MESSAGE);

    const before = settingsValues(current);
    const after = applySettingsPatch(before, parsed.data);
    const consistencyErrors = validateSettingsConsistency(after);
    if (Object.keys(consistencyErrors).length > 0) throw new ValidationError(undefined, consistencyErrors);

    const changes = diffSettings(before, after);
    if (Object.keys(changes).length === 0) return current;
    if (changes["features.demoMode"]?.to === true) await assertSampleMarketplaceSeeded(session);

    const set: Record<string, unknown> = { updatedBy: isObjectIdString(actor.id) ? toObjectId(actor.id) : null };
    for (const [path, change] of Object.entries(changes)) set[path] = change.to;

    const next = await PlatformSettingsModel.findOneAndUpdate(
      { key: PLATFORM_SETTINGS_KEY, version: expectedVersion },
      { $set: set, $inc: { version: 1 } },
      { returnDocument: "after", runValidators: true, session },
    ).lean<LeanSettings>();
    if (!next) throw new ConflictError(STALE_VERSION_MESSAGE);

    // An array, not an object keyed by path: stored field names must not contain dots.
    await recordAudit({
      actor,
      action: "settings.updated",
      targetType: "platformSettings",
      targetId: PLATFORM_SETTINGS_KEY,
      metadata: {
        changes: Object.entries(changes).map(([field, change]) => ({ field, ...change })),
        version: next.version,
      },
      session,
    });
    // Its own entry, so the legal review sign-off is easy to find (§28).
    const legalReview = changes["legal.reviewed"];
    if (legalReview) {
      await recordAudit({
        actor,
        action: "settings.legal_review_changed",
        targetType: "platformSettings",
        targetId: PLATFORM_SETTINGS_KEY,
        metadata: { reviewed: legalReview.to === true, version: next.version },
        session,
      });
    }
    // Sample sign-in turned off: the showcase accounts are signed out everywhere now, not when their sessions expire (§17).
    if (changes["features.showcaseLogins"]?.to === false) {
      const sessions = await deleteShowcaseSessions(session);
      await recordAudit({
        actor,
        action: "demo.showcase_signed_out",
        targetType: "demo_data",
        targetId: "showcase",
        metadata: { sessions, reason: "showcase_logins_off", version: next.version },
        session,
      });
    }
    return next;
  });

  invalidatePlatformSettingsCache();
  return toSettingsDTO(updated);
}
