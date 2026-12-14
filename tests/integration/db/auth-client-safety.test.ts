import { MongoClient, ObjectId, type Db } from "mongodb";
import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { GET as authGet } from "@/app/api/auth/[...all]/route";
import { revokeUserSessions } from "@/server/auth/admin-users";
import { getAuth } from "@/server/auth/auth";
import { getViewer } from "@/server/auth/viewer";
import { connectDB, disconnectDB, getAuthMongoClient } from "@/server/db/connect";
import { ProductionSafetyError } from "@/server/errors";
import { setupTestDatabase } from "../../helpers/db";
import { setCookies, setRequestHeaders } from "../../helpers/next";

/**
 * docs/ARCHITECTURE.md §27.3: outside a real production server, Better Auth's
 * MongoDB client must refuse a database marked production, like `connectDB()`.
 * The client runs the check itself (`getAuthMongoClient()`), and `getAuth()`
 * is the only way to reach Better Auth, so every entry point is covered: the
 * HTTP endpoints, the session lookup behind every guard, and paths that never
 * call `connectDB()` (for example `revokeUserSessions`). A process that has not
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
      await expect(getViewer()).rejects.toBeInstanceOf(ProductionSafetyError);
      await expect(getAuth()).rejects.toBeInstanceOf(ProductionSafetyError);
    } finally {
      await removeMarkerAndReconnect();
    }
  });

  it("refuses Better Auth itself, without connectDB(), so no entry point can skip the check", async () => {
    const userId = new ObjectId();
    await withRawDb((db) =>
      db.collection("sessions").insertOne({
        // Better Auth's MongoDB adapter stores references as ObjectIds.
        userId,
        token: "auth-client-safety-token",
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );
    await markProductionInFreshProcess();
    try {
      // getAuth() alone: no Mongoose connection is opened, the auth client refuses by itself.
      await expect(getAuth()).rejects.toBeInstanceOf(ProductionSafetyError);
      await expect(getAuthMongoClient()).rejects.toBeInstanceOf(ProductionSafetyError);
      expect(mongoose.connection.readyState).toBe(0);
      // An entry point that never calls connectDB() is refused before it deletes anything.
      await expect(revokeUserSessions(userId.toHexString())).rejects.toBeInstanceOf(ProductionSafetyError);
      expect(mongoose.connection.readyState).toBe(0);
      expect(await withRawDb((db) => db.collection("sessions").countDocuments({ userId }))).toBe(1);
    } finally {
      await removeMarkerAndReconnect();
    }
    // The refused client was discarded: once the database is no longer marked, Better Auth works again.
    await revokeUserSessions(userId.toHexString());
    expect(await withRawDb((db) => db.collection("sessions").countDocuments({ userId }))).toBe(0);
  });
});
