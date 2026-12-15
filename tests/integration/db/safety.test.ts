import { MongoClient } from "mongodb";
import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { connectDB, disconnectDB, getAuthMongoClient } from "@/server/db/connect";
import {
  assertSafeForDestructiveOperation,
  checkDestructiveOperationSafety,
  ensureProductionMarkerAtStartup,
  markDatabaseEnvironment,
  markLocalDevelopmentDatabase,
  ProductionSafetyError,
  readDatabaseEnvironmentMarker,
} from "@/server/db/safety";
import { setupTestDatabase } from "../../helpers/db";

setupTestDatabase();

interface MarkerDoc {
  _id: string;
  environment: string;
  setAt: Date;
  setBy: string;
}

function testDb(): mongoose.mongo.Db {
  const db = mongoose.connection.db;
  if (!db) throw new Error("not connected");
  return db;
}

async function writeMarker(environment: string): Promise<void> {
  await testDb()
    .collection<MarkerDoc>("forgeMeta")
    .updateOne({ _id: "environment" }, { $set: { environment, setAt: new Date(), setBy: "test" } }, { upsert: true });
}

/** A complete production environment made of test fixtures (never real values). */
function stubProductionEnv(options: { allowDevServices: boolean }): void {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("APP_URL", "https://forge.example.test");
  vi.stubEnv("EMAIL_TRANSPORT", "resend");
  vi.stubEnv("RESEND_API_KEY", "re_test_fixture_not_a_key");
  vi.stubEnv("STORAGE_DRIVER", "s3");
  vi.stubEnv("S3_PUBLIC_URL", "https://files.forge.example.test");
  vi.stubEnv("S3_BUCKET", "forge-test-fixture");
  vi.stubEnv("S3_ACCESS_KEY", "fixture-access-key");
  vi.stubEnv("S3_SECRET_KEY", "fixture-secret-key");
  vi.stubEnv("FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION", options.allowDevServices ? "true" : "false");
  resetEnvCache();
}

/** Pretend the live connection points somewhere else (host resolution only). */
function fakeLiveHosts(options: { hosts?: Array<{ host: string; port: number }>; srvHost?: string }): void {
  const fakeClient = { options } as unknown as ReturnType<typeof mongoose.connection.getClient>;
  vi.spyOn(mongoose.connection, "getClient").mockReturnValue(fakeClient);
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
});

describe("assertSafeForDestructiveOperation", () => {
  it("allows an unmarked ephemeral Vitest database under NODE_ENV=test", async () => {
    await expect(assertSafeForDestructiveOperation("test")).resolves.toBeUndefined();
  });

  it("allows a local database marked development", async () => {
    await expect(markLocalDevelopmentDatabase("test")).resolves.toBe("marked");
    await expect(assertSafeForDestructiveOperation("test")).resolves.toBeUndefined();
  });

  it("refuses a database marked production", async () => {
    await writeMarker("production");
    await expect(assertSafeForDestructiveOperation("demo seed")).rejects.toThrow(/marked as production/);
    await expect(assertSafeForDestructiveOperation("demo seed")).rejects.toBeInstanceOf(ProductionSafetyError);
  });

  it("refuses an unmarked database outside NODE_ENV=test", async () => {
    vi.stubEnv("NODE_ENV", "development");
    resetEnvCache();
    await expect(assertSafeForDestructiveOperation("demo reset")).rejects.toThrow(/not marked as a development database/);
  });

  it("refuses a production server even on a local development database", async () => {
    await markLocalDevelopmentDatabase("test");
    stubProductionEnv({ allowDevServices: false });
    await expect(assertSafeForDestructiveOperation("demo seed")).rejects.toThrow(/production mode/);
  });

  it("allows local production-build testing on a local development database", async () => {
    await markLocalDevelopmentDatabase("test");
    stubProductionEnv({ allowDevServices: true });
    await expect(assertSafeForDestructiveOperation("e2e reset")).resolves.toBeUndefined();
  });

  it("refuses a non-local connection even when the database is marked development", async () => {
    await markLocalDevelopmentDatabase("test");
    fakeLiveHosts({ hosts: [{ host: "db1.example.com", port: 27017 }] });
    const error: unknown = await assertSafeForDestructiveOperation("demo seed").catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ProductionSafetyError);
    const message = error instanceof Error ? error.message : "";
    expect(message).toMatch(/not local/);
    // Thrown messages never name hosts; the target only goes to the server log.
    expect(message).not.toMatch(/example\.com/);
  });

  it("refuses an SRV (cloud) connection", async () => {
    await markLocalDevelopmentDatabase("test");
    fakeLiveHosts({ srvHost: "cluster0.example.mongodb.net" });
    await expect(assertSafeForDestructiveOperation("demo reset")).rejects.toBeInstanceOf(ProductionSafetyError);
  });
});

describe("checkDestructiveOperationSafety", () => {
  it("reports the credential-free target when allowed", async () => {
    await markLocalDevelopmentDatabase("test");
    const safety = await checkDestructiveOperationSafety();
    expect(safety.allowed).toBe(true);
    if (safety.allowed) expect(safety.target).toMatch(/^mongodb:\/\/127\.0\.0\.1:\d+\/forge_test_/);
  });

  it("explains a refusal without throwing and without naming hosts", async () => {
    fakeLiveHosts({ srvHost: "cluster0.example.mongodb.net" });
    const safety = await checkDestructiveOperationSafety();
    expect(safety).toEqual({ allowed: false, reason: "the database is not local" });
  });

  it("refuses on a production server", async () => {
    stubProductionEnv({ allowDevServices: false });
    await expect(checkDestructiveOperationSafety()).resolves.toEqual({
      allowed: false,
      reason: "the server is running in production mode",
    });
  });
});

describe("environment marker", () => {
  it("is absent on a fresh database", async () => {
    await expect(readDatabaseEnvironmentMarker()).resolves.toBeNull();
  });

  it("marks a fresh local database as development once", async () => {
    await expect(markLocalDevelopmentDatabase("test")).resolves.toBe("marked");
    await expect(markLocalDevelopmentDatabase("test")).resolves.toBe("already-marked");
    await expect(readDatabaseEnvironmentMarker()).resolves.toBe("development");
  });

  it("makes the production marker permanent", async () => {
    await markDatabaseEnvironment("production", "test");
    await expect(markDatabaseEnvironment("development", "test")).rejects.toBeInstanceOf(ProductionSafetyError);
    await expect(markLocalDevelopmentDatabase("test", { confirmExistingData: true })).rejects.toThrow(/permanent/);
    await expect(readDatabaseEnvironmentMarker()).resolves.toBe("production");
  });

  it("only marks loopback databases as development", async () => {
    fakeLiveHosts({ hosts: [{ host: "10.0.0.5", port: 27017 }] });
    await expect(markDatabaseEnvironment("development", "test")).rejects.toThrow(/local/);
    await expect(markLocalDevelopmentDatabase("test")).rejects.toThrow(/local/);
  });

  it("needs explicit confirmation to mark an unmarked database that already holds real accounts", async () => {
    await testDb().collection("users").insertOne({ email: "someone@example.com", isDemo: false });
    await expect(markLocalDevelopmentDatabase("test")).rejects.toThrow(/--confirm-development-database/);
    await expect(readDatabaseEnvironmentMarker()).resolves.toBeNull();
    await expect(markLocalDevelopmentDatabase("test", { confirmExistingData: true })).resolves.toBe("marked");
  });

  it("does not need confirmation when the only accounts are demo accounts", async () => {
    await testDb().collection("users").insertOne({ email: "demo.user.1@demo.forge.invalid", isDemo: true });
    await expect(markLocalDevelopmentDatabase("test")).resolves.toBe("marked");
  });
});

describe("ensureProductionMarkerAtStartup", () => {
  it("does nothing outside production", async () => {
    await ensureProductionMarkerAtStartup();
    await expect(readDatabaseEnvironmentMarker()).resolves.toBeNull();
  });

  it("does nothing during local production-build testing", async () => {
    stubProductionEnv({ allowDevServices: true });
    await ensureProductionMarkerAtStartup();
    await expect(readDatabaseEnvironmentMarker()).resolves.toBeNull();
  });

  it("marks an unmarked database as production on a production server", async () => {
    stubProductionEnv({ allowDevServices: false });
    await ensureProductionMarkerAtStartup();
    await expect(readDatabaseEnvironmentMarker()).resolves.toBe("production");
  });

  it("refuses to start a production server against a development database", async () => {
    await markLocalDevelopmentDatabase("test");
    stubProductionEnv({ allowDevServices: false });
    await expect(ensureProductionMarkerAtStartup()).rejects.toBeInstanceOf(ProductionSafetyError);
    await expect(readDatabaseEnvironmentMarker()).resolves.toBe("development");
  });
});

describe("connectDB local-only rule", () => {
  const remoteUri = "mongodb+srv://forge-user:not-a-real-password@cluster0.example.mongodb.net/forge";

  it("refuses a remote database in development or test processes before connecting", async () => {
    await disconnectDB();
    vi.stubEnv("MONGODB_URI", remoteUri);
    resetEnvCache();
    try {
      const error: unknown = await connectDB().catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(ProductionSafetyError);
      expect(error instanceof Error ? error.message : "").not.toMatch(/example|not-a-real-password/);
      expect(mongoose.connection.readyState).toBe(0);
      await expect(getAuthMongoClient()).rejects.toBeInstanceOf(ProductionSafetyError);
    } finally {
      vi.unstubAllEnvs();
      resetEnvCache();
      await connectDB();
    }
  });

  it("refuses a remote database during local production-build testing", async () => {
    await disconnectDB();
    stubProductionEnv({ allowDevServices: true });
    vi.stubEnv("MONGODB_URI", remoteUri);
    resetEnvCache();
    try {
      await expect(connectDB()).rejects.toBeInstanceOf(ProductionSafetyError);
    } finally {
      vi.unstubAllEnvs();
      resetEnvCache();
      await connectDB();
    }
  });

  it("lets a real production server use a remote database (no connection is opened here)", async () => {
    await disconnectDB();
    stubProductionEnv({ allowDevServices: false });
    vi.stubEnv("MONGODB_URI", remoteUri);
    resetEnvCache();
    try {
      // A real production server skips the marker read, so the client is handed out unconnected.
      await expect(getAuthMongoClient()).resolves.toBeInstanceOf(MongoClient);
    } finally {
      await disconnectDB();
      vi.unstubAllEnvs();
      resetEnvCache();
      await connectDB();
    }
  });
});

describe("connectDB production refusal", () => {
  async function removeMarkerWithoutConnectDB(): Promise<void> {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is not set");
    const client = new MongoClient(uri);
    try {
      await client.db(process.env.MONGODB_DB_NAME).collection<MarkerDoc>("forgeMeta").deleteOne({ _id: "environment" });
    } finally {
      await client.close();
    }
  }

  it("refuses to connect a development or test process to a production database", async () => {
    await writeMarker("production");
    await disconnectDB();
    try {
      await expect(connectDB()).rejects.toBeInstanceOf(ProductionSafetyError);
      expect(mongoose.connection.readyState).toBe(0);
    } finally {
      await removeMarkerWithoutConnectDB();
      await connectDB();
    }
  });

  it("refuses local production-build testing against a production database", async () => {
    await writeMarker("production");
    await disconnectDB();
    stubProductionEnv({ allowDevServices: true });
    try {
      await expect(connectDB()).rejects.toThrow(/marked as production/);
    } finally {
      vi.unstubAllEnvs();
      resetEnvCache();
      await removeMarkerWithoutConnectDB();
      await connectDB();
    }
  });

  it("lets a real production server connect to its production database", async () => {
    await writeMarker("production");
    await disconnectDB();
    stubProductionEnv({ allowDevServices: false });
    try {
      await expect(connectDB()).resolves.toBeDefined();
    } finally {
      vi.unstubAllEnvs();
      resetEnvCache();
      await testDb().collection<MarkerDoc>("forgeMeta").deleteOne({ _id: "environment" });
      // Reconnect under the test environment (autoIndex differs in production mode).
      await disconnectDB();
      await connectDB();
    }
  });
});
