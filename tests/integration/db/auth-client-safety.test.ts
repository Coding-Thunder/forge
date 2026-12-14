import { MongoClient, type Db } from "mongodb";
import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";
import { GET as authGet } from "@/app/api/auth/[...all]/route";
import { getAuth } from "@/server/auth/auth";
import { getViewer } from "@/server/auth/viewer";
import { connectDB, disconnectDB } from "@/server/db/connect";
import { ProductionSafetyError } from "@/server/errors";
import { setupTestDatabase } from "../../helpers/db";
import { setCookies, setRequestHeaders } from "../../helpers/next";

/**
 * docs/ARCHITECTURE.md §27.3: outside a real production server, Better Auth's
 * MongoDB client must refuse a database marked production, like `connectDB()`.
 * Better Auth's HTTP endpoints and the session lookup behind every guard
 * reach the database through that client, so they must not run before the
 * same database has passed `connectDB()`'s checks: a process that has not
 * connected yet (a fresh dev server) must not read or write a production
 * database through Better Auth.
 */

setupTestDatabase();

const ORIGIN = "http://localhost:3000";

interface MarkerDoc {
  _id: string;
  environment: string;
  setAt: Date;
  setBy: string;
}

/** A separate driver client on this file's test database (bypasses the app's connection caches). */
async function withRawDb<T>(run: (db: Db) => Promise<T>): Promise<T> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  const client = new MongoClient(uri);
  try {
    return await run(client.db(process.env.MONGODB_DB_NAME));
  } finally {
    await client.close();
  }
}

/** Marks this test database production, then drops the app's connections, as in a process that has not connected yet. */
async function markProductionInFreshProcess(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  await db
    .collection<MarkerDoc>("forgeMeta")
    .updateOne({ _id: "environment" }, { $set: { environment: "production", setAt: new Date(), setBy: "test" } }, { upsert: true });
  await disconnectDB();
}

async function removeMarkerAndReconnect(): Promise<void> {
  await withRawDb((db) => db.collection<MarkerDoc>("forgeMeta").deleteOne({ _id: "environment" }));
  await connectDB();
}

describe("Better Auth and the production marker", () => {
  it("refuses Better Auth's HTTP endpoints on a database marked production, before anything is written", async () => {
    await markProductionInFreshProcess();
    try {
      const response = await authGet(new Request(`${ORIGIN}/api/auth/get-session`, { headers: { "x-forwarded-for": "198.51.100.140" } }));
      expect(response.status).toBe(403);
      // Better Auth's database rate limiter writes one record per HTTP request when it runs.
      expect(await withRawDb((db) => db.collection("rateLimits").countDocuments({}))).toBe(0);
    } finally {
      await removeMarkerAndReconnect();
    }
  });

  it("refuses the session lookup on a database marked production before Better Auth reads the session", async () => {
    await markProductionInFreshProcess();
    try {
      setRequestHeaders({ "x-forwarded-for": "198.51.100.141" });
      setCookies({ "forge.session_token": "session-token.signature" });
      const getSession = vi.spyOn(getAuth().api, "getSession");
      await expect(getViewer()).rejects.toBeInstanceOf(ProductionSafetyError);
      expect(getSession).not.toHaveBeenCalled();
    } finally {
      await removeMarkerAndReconnect();
    }
  });
});
