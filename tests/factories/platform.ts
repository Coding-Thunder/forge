import type {
  PlanLimits,
  PlatformBilling,
  PlatformFeatures,
  PlatformLegal,
  PlatformPricing,
  PlatformSupport,
} from "@/lib/domain/platform-settings";
import { AnnouncementModel, type AnnouncementAttrs, type AnnouncementDocument } from "@/server/models/announcement";
import {
  ContactMessageModel,
  type ContactMessageAttrs,
  type ContactMessageDocument,
} from "@/server/models/contact-message";
import { CounterModel, type CounterDocument } from "@/server/models/counter";
import { DemoMetadataModel, type DemoMetadataAttrs, type DemoMetadataDocument } from "@/server/models/demo-metadata";
import {
  PLATFORM_SETTINGS_KEY,
  PlatformSettingsModel,
  type PlatformSettingsDocument,
} from "@/server/models/platform-settings";
import { invalidatePlatformSettingsCache } from "@/server/services/settings";
import { nextFactoryId } from "./sequence";
import { createAdminUser } from "./users";

/** Factories for platform documents: settings, announcements, demo batches, contact messages, counters. */

export interface PlatformSettingsOverrides {
  pricing?: Partial<PlatformPricing>;
  plans?: { member?: Partial<PlanLimits> };
  features?: Partial<PlatformFeatures>;
  billing?: Partial<PlatformBilling>;
  support?: Partial<PlatformSupport>;
  legal?: Partial<PlatformLegal>;
  version?: number;
}

function flatten(value: object, prefix: string, out: Record<string, unknown>): Record<string, unknown> {
  for (const [key, item] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (item !== null && typeof item === "object" && !(item instanceof Date)) flatten(item, path, out);
    else if (item !== undefined) out[path] = item;
  }
  return out;
}

/**
 * Create (or change) the "global" settings document directly, bypassing the
 * service's permission and version checks, and clear the settings cache.
 * Unset values keep the §8 defaults.
 */
export async function createPlatformSettings(
  overrides: PlatformSettingsOverrides = {},
): Promise<PlatformSettingsDocument> {
  const set = flatten(overrides, "", {});
  const settings = await PlatformSettingsModel.findOneAndUpdate(
    { key: PLATFORM_SETTINGS_KEY },
    Object.keys(set).length > 0 ? { $set: set } : { $setOnInsert: { key: PLATFORM_SETTINGS_KEY } },
    { upsert: true, setDefaultsOnInsert: true, returnDocument: "after", runValidators: true },
  ).orFail();
  invalidatePlatformSettingsCache();
  return settings;
}

/** An active INFO announcement for everyone that started a minute ago (creates the admin author). */
export async function createAnnouncement(overrides: Partial<AnnouncementAttrs> = {}): Promise<AnnouncementDocument> {
  const createdBy = overrides.createdBy ?? (await createAdminUser())._id;
  return AnnouncementModel.create({
    title: "Scheduled maintenance on Sunday",
    body: "FORGE will be read-only on Sunday from 2:00 to 2:30 am IST while we upgrade our database.",
    audience: "ALL",
    level: "INFO",
    startsAt: new Date(Date.now() - 60_000),
    endsAt: null,
    isActive: true,
    createdBy,
    ...overrides,
  });
}

/** A COMPLETE demo seed batch record. */
export async function createDemoMetadata(overrides: Partial<DemoMetadataAttrs> = {}): Promise<DemoMetadataDocument> {
  const n = nextFactoryId();
  return DemoMetadataModel.create({
    batchId: `demo-batch-${n}`,
    seed: 20261211,
    status: "COMPLETE",
    counts: { users: 12, jobs: 30, proposals: 45 },
    startedAt: new Date(),
    finishedAt: new Date(),
    kind: "SEED",
    ...overrides,
  });
}

/** A NEW general enquiry from the contact form. */
export async function createContactMessage(
  overrides: Partial<ContactMessageAttrs> = {},
): Promise<ContactMessageDocument> {
  const n = nextFactoryId();
  return ContactMessageModel.create({
    name: "Priya Raman",
    email: `visitor${n}@forge.test`,
    topic: "GENERAL",
    message: "We are a ten-person studio and want to know how invitations work before we post our first job.",
    status: "NEW",
    ip: "127.0.0.1",
    ...overrides,
  });
}

/** A named sequence starting at `seq` (the next `nextSequence(name)` returns seq + 1). */
export async function createCounter(name: string, seq = 0): Promise<CounterDocument> {
  return CounterModel.create({ _id: name, seq });
}
