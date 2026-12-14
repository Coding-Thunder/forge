import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { connectDB } from "@/server/db/connect";
import { logger } from "@/server/logger";

/**
 * GET /api/health for uptime checks: `{ status, database, time }`. 200 when
 * the database answers a ping, 503 ("degraded") when it does not. No
 * configuration or version details are exposed.
 */

const PING_TIMEOUT_MS = 3_000;

async function pingDatabase(): Promise<boolean> {
  try {
    await connectDB();
    const db = mongoose.connection.db;
    if (!db) return false;
    await db.command({ ping: 1 }, { timeoutMS: PING_TIMEOUT_MS });
    return true;
  } catch (error) {
    logger.warn("health.database_unreachable", { error });
    return false;
  }
}

export async function GET(): Promise<Response> {
  const databaseUp = await pingDatabase();
  return NextResponse.json(
    { status: databaseUp ? "ok" : "degraded", database: databaseUp ? "up" : "down", time: new Date().toISOString() },
    { status: databaseUp ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
