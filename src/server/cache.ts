import "server-only";

/**
 * Small in-process TTL cache for read-mostly, non-personal data (platform
 * settings, taxonomy, active announcements). Works the same inside Next.js,
 * CLI scripts and tests.
 *
 * Each server instance caches independently; writes call `invalidateCache`
 * locally and other instances pick up changes within the TTL (keep TTLs short,
 * at most 60 seconds). Never cache personal or permission-dependent data here.
 */

interface Entry {
  value?: unknown;
  expiresAt: number;
  pending?: Promise<unknown>;
}

const globalForCache = globalThis as unknown as { __forgeTtlCache?: Map<string, Entry> };
const store: Map<string, Entry> = (globalForCache.__forgeTtlCache ??= new Map());

export async function memoizeWithTtl<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const existing = store.get(key);
  if (existing && existing.pending) return existing.pending as Promise<T>;
  if (existing && existing.expiresAt > now && "value" in existing) return existing.value as T;

  const pending = load().then(
    (value) => {
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    },
    (error: unknown) => {
      store.delete(key);
      throw error;
    },
  );
  store.set(key, { expiresAt: 0, pending });
  return pending;
}

/** Remove one key, or every key starting with `prefix*` when it ends in "*". */
export function invalidateCache(keyOrPrefix: string): void {
  if (keyOrPrefix.endsWith("*")) {
    const prefix = keyOrPrefix.slice(0, -1);
    for (const key of store.keys()) if (key.startsWith(prefix)) store.delete(key);
    return;
  }
  store.delete(keyOrPrefix);
}

/** Tests only. */
export function clearCache(): void {
  store.clear();
}
