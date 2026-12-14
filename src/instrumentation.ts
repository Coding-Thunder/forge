import { PHASE_PRODUCTION_BUILD } from "next/constants";

/**
 * Server start-up checks (docs/ARCHITECTURE.md §8, §27), run once per server
 * process before it accepts requests:
 *
 * 1. Validate the environment (fails fast and names the invalid variables,
 *    never their values).
 * 2. In production, refuse a database marked "development" and mark an
 *    unmarked one as "production".
 *
 * Skipped during `next build`, which must not need runtime configuration or a
 * database.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return;

  const { validateEnv } = await import("@/lib/env");
  validateEnv();

  const { ensureProductionMarkerAtStartup } = await import("@/server/db/safety");
  await ensureProductionMarkerAtStartup();
}
