// What: process helpers for the E2E harness: find the project root, check that the dev MongoDB answers, run a TypeScript script with tsx and an explicit environment.
// Inputs: a start directory; the E2E MongoDB URI (fixed); script paths, arguments and a complete child environment.
// Outputs: the root path; clear errors ("run pnpm db:dev"); resolved/rejected promises for child scripts (their output is relayed with a prefix).
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { MongoClient } from "mongodb";
import { E2E_DB_NAME, E2E_MONGODB_URI } from "./constants";
import { e2eTargetProblem, type E2eChildEnv } from "./env";

/** Walks up from `start` to the FORGE project root (package.json "name": "forge" next to scripts/dev-mongo.sh). */
export function findProjectRoot(start: string = process.cwd()): string {
  let dir = path.resolve(start);
  for (;;) {
    const manifest = path.join(dir, "package.json");
    if (existsSync(manifest) && existsSync(path.join(dir, "scripts", "dev-mongo.sh"))) {
      const parsed: unknown = JSON.parse(readFileSync(manifest, "utf8"));
      if (typeof parsed === "object" && parsed !== null && "name" in parsed && parsed.name === "forge") return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`Could not find the FORGE project root above ${start}.`);
    dir = parent;
  }
}

/** Resolves a package entry from the project's node_modules (for example "next/dist/bin/next", "tsx/cli"). */
export function resolveFromProject(root: string, specifier: string): string {
  return createRequire(path.join(root, "package.json")).resolve(specifier);
}

export const MONGO_NOT_RUNNING_MESSAGE =
  "The development MongoDB on 127.0.0.1:27018 is not reachable, so the E2E database (forge_e2e) cannot be used. Start it with `pnpm db:dev`, then rerun the E2E suite.";

/**
 * Pings the server that holds the E2E database (an `admin` ping, no data is
 * read or written). Throws a clear error when `pnpm db:dev` is not running.
 */
export async function assertE2eMongoReachable(timeoutMs = 4_000): Promise<void> {
  const problem = e2eTargetProblem(E2E_MONGODB_URI, E2E_DB_NAME);
  if (problem) throw new Error(problem);
  const client = new MongoClient(E2E_MONGODB_URI, {
    serverSelectionTimeoutMS: timeoutMs,
    connectTimeoutMS: timeoutMs,
  });
  try {
    await client.connect();
    await client.db("admin").command({ ping: 1 });
  } catch (error) {
    const detail = error instanceof Error ? ` (${error.name}: ${error.message})` : "";
    throw new Error(`${MONGO_NOT_RUNNING_MESSAGE}${detail}`);
  } finally {
    await client.close().catch(() => undefined);
  }
}

export interface ScriptRunOptions {
  root: string;
  /** Path relative to the root, e.g. "scripts/db-init.ts". */
  script: string;
  args?: string[];
  /** The COMPLETE environment of the child (see e2eProcessEnv); nothing else is inherited. */
  env: E2eChildEnv;
  /** Prefix for relayed output. */
  label: string;
  timeoutMs?: number;
  /** Relay every output line (default: only lines that start with "[" plus everything on failure). */
  verbose?: boolean;
}

export interface ScriptRunResult {
  code: number | null;
  output: string;
}

/**
 * Runs `node <tsx cli> --tsconfig tsconfig.scripts.json <script> ...args` with
 * exactly `env` (no --env-file, no .env.local), and rejects on a non-zero
 * exit with the script's output in the error message.
 */
export function runTsxScript(options: ScriptRunOptions): Promise<ScriptRunResult> {
  const problem = e2eTargetProblem(options.env.MONGODB_URI, options.env.MONGODB_DB_NAME);
  if (problem) return Promise.reject(new Error(`${options.label}: ${problem}`));
  const tsxCli = resolveFromProject(options.root, "tsx/cli");
  const args = [tsxCli, "--tsconfig", "tsconfig.scripts.json", options.script, ...(options.args ?? [])];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: options.root,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const prefix = `[e2e:${options.label}]`;
    const relay = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      output += text;
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        if (!options.verbose && !line.startsWith("[")) continue;
        process.stdout.write(line.startsWith(prefix) ? `${line}\n` : `${prefix} ${line}\n`);
      }
    };
    child.stdout.on("data", relay);
    child.stderr.on("data", relay);
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, options.timeoutMs ?? 120_000);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve({ code, output });
        return;
      }
      const reason = signal ? `was stopped by ${signal}` : `exited with code ${code}`;
      reject(new Error(`[e2e:${options.label}] ${options.script} ${reason}.\n${output.trim()}`));
    });
  });
}
