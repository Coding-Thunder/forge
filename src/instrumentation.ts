import { PHASE_PRODUCTION_BUILD } from "next/constants";

/**
 * Server start-up checks (docs/ARCHITECTURE.md §8, §27), run once per server
 * process before it accepts requests:
 *
 * 1. Validate the environment (fails fast and names the invalid variables,
 *    never their values), and say in the log when FORGE sends no email or
 *    keeps uploads on local disk.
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
  const settings = validateEnv();
  if (settings.NODE_ENV === "production") {
    const { logger } = await import("@/server/logger");
    if (settings.EMAIL_TRANSPORT === "none") {
      logger.info("startup.email_off", { detail: "EMAIL_TRANSPORT=none: no email is sent; admins issue password reset links" });
    }
    if (settings.STORAGE_DRIVER === "local") {
      logger.warn("startup.local_storage", {
        detail: "Uploads are kept on this server's disk; on an ephemeral disk they are lost on every redeploy or restart",
      });
    }
  }

  const { ensureProductionMarkerAtStartup } = await import("@/server/db/safety");
  await ensureProductionMarkerAtStartup();
}
