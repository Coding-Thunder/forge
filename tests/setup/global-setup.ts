import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { MongoClient } from "mongodb";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import type { TestProject } from "vitest/node";

/**
 * Vitest global setup (runs once per `vitest run`, in the main process).
 *
 * Starts ONE single-member MongoDB replica set (wiredTiger, so transactions
 * work) with the mongod binary that is already installed on this machine. It
 * never downloads a binary. Binary lookup order:
 *   1. MONGOMS_SYSTEM_BINARY (explicit override)
 *   2. /opt/homebrew/bin/mongod
 *   3. `which mongod`
 * The detected version is passed to mongodb-memory-server so a version that
 * differs from the library's default is accepted as-is.
 *
 * Provides `mongoBaseUri` (no database name) and `testRunDir` (a temporary
 * directory removed on teardown) to every test file through `inject()`.
 */

declare module "vitest" {
  export interface ProvidedContext {
    /** Replica set connection string without a database name. */
    mongoBaseUri: string;
    /** Temporary directory for this run; each test file uses its own subfolder. */
    testRunDir: string;
  }
}

const HOMEBREW_MONGOD = "/opt/homebrew/bin/mongod";

function isExecutable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function locateMongod(): string {
  const override = process.env.MONGOMS_SYSTEM_BINARY?.trim();
  if (override) {
    if (!isExecutable(override)) {
      throw new Error(`MONGOMS_SYSTEM_BINARY points to "${override}", which is not an executable file.`);
    }
    return override;
  }
  if (existsSync(HOMEBREW_MONGOD) && isExecutable(HOMEBREW_MONGOD)) return HOMEBREW_MONGOD;
  const which = spawnSync("which", ["mongod"], { encoding: "utf8" });
  const found = which.status === 0 ? which.stdout.trim() : "";
  if (found && isExecutable(found)) return found;
  throw new Error(
    "Could not find an installed mongod binary. Install MongoDB Community Server " +
      "(brew install mongodb-community) or set MONGOMS_SYSTEM_BINARY to the mongod path. " +
      "Tests never download MongoDB.",
  );
}

function readMongodVersion(binary: string): string {
  const result = spawnSync(binary, ["--version"], { encoding: "utf8" });
  const match = /db version v?(\d+\.\d+\.\d+)/i.exec(`${result.stdout ?? ""}\n${result.stderr ?? ""}`);
  if (!match?.[1]) {
    throw new Error(`Could not read the version of ${binary} (mongod --version gave no "db version" line).`);
  }
  return match[1];
}

async function waitForPrimary(uri: string): Promise<void> {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 30_000 });
  try {
    await client.connect();
    await client.db("admin").command({ ping: 1 });
  } finally {
    await client.close();
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const binary = locateMongod();
  const version = readMongodVersion(binary);

  // mongodb-memory-server reads these at call time. Never download, always use
  // the installed binary, and skip its version warning: we pass the real version.
  process.env.MONGOMS_RUNTIME_DOWNLOAD = "false";
  process.env.MONGOMS_SYSTEM_BINARY = binary;
  process.env.MONGOMS_SYSTEM_BINARY_VERSION_CHECK = "false";

  const replSet = await MongoMemoryReplSet.create({
    binary: { systemBinary: binary, version },
    replSet: {
      count: 1,
      // Loopback only: test setup refuses any non-local database (docs/ARCHITECTURE.md §27).
      ip: "127.0.0.1",
      storageEngine: "wiredTiger",
      // Keep the cache small: the suite shares a 16 GB machine with other work.
      args: ["--wiredTigerCacheSizeGB", "0.25"],
    },
  });

  const runDir = mkdtempSync(path.join(tmpdir(), "forge-test-run-"));
  try {
    const uri = replSet.getUri();
    await waitForPrimary(uri);
    project.provide("mongoBaseUri", uri);
    project.provide("testRunDir", runDir);
  } catch (error) {
    await replSet.stop({ doCleanup: true });
    rmSync(runDir, { recursive: true, force: true });
    throw error;
  }

  return async () => {
    await replSet.stop({ doCleanup: true });
    rmSync(runDir, { recursive: true, force: true });
  };
}
