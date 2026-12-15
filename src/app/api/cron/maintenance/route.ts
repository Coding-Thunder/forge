import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { logger } from "@/server/logger";
import { runMaintenance } from "@/server/services/billing/maintenance";

/**
 * GET or POST /api/cron/maintenance (docs/ARCHITECTURE.md §18, §21): membership
 * expiry, renewal reminders, payment reconciliation, stale checkout cleanup,
 * job invitation expiry (genuine and sample counted apart, §17) and queued
 * email retries. The JSON body is the `MaintenanceReport` plus `ok`.
 * Authenticated by `Authorization: Bearer <CRON_SECRET>` (compared in constant
 * time); 401 without it or with a wrong one, 503 when CRON_SECRET is not set.
 */

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Constant-time comparison of the bearer token with CRON_SECRET (hashing first equalises lengths). */
function hasValidToken(request: NextRequest, secret: string): boolean {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match?.[1]) return false;
  return timingSafeEqual(digest(match[1]), digest(secret));
}

async function handle(request: NextRequest): Promise<Response> {
  try {
    const secret = env().CRON_SECRET;
    if (!secret) {
      logger.warn("cron.maintenance_not_configured", {});
      return NextResponse.json(
        { error: { code: "UNAVAILABLE", message: "CRON_SECRET is not configured." } },
        { status: 503, headers: NO_STORE },
      );
    }
    if (!hasValidToken(request, secret)) {
      logger.warn("cron.maintenance_unauthorized", {});
      return NextResponse.json(
        { error: { code: "UNAUTHENTICATED", message: "A valid cron token is required." } },
        { status: 401, headers: { ...NO_STORE, "WWW-Authenticate": "Bearer" } },
      );
    }
    const report = await runMaintenance();
    return NextResponse.json({ ok: report.failed.length === 0, ...report }, { status: report.failed.length === 0 ? 200 : 500, headers: NO_STORE });
  } catch (error) {
    logger.error("cron.maintenance_failed", { error });
    return NextResponse.json({ error: { code: "INTERNAL", message: "Maintenance failed." } }, { status: 500, headers: NO_STORE });
  }
}

export async function GET(request: NextRequest): Promise<Response> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<Response> {
  return handle(request);
}
