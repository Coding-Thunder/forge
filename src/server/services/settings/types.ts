import type { PlatformSettingsValues } from "@/lib/domain/platform-settings";

/**
 * Platform settings as returned by `getPlatformSettings()`: plain and
 * serializable (safe to pass to client components). The object is shared by
 * every caller within the cache TTL and deep-frozen, so never mutate it; copy
 * what you need (`{ ...settings.pricing }`).
 */
export interface PlatformSettingsDTO extends PlatformSettingsValues {
  /** Optimistic-concurrency version; pass it back to `updatePlatformSettings`. */
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

/** One changed setting; the audit entry lists them as `{ field: "pricing.monthly", from, to }`. */
export interface SettingsChange {
  from: unknown;
  to: unknown;
}
