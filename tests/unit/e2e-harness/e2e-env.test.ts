// What: Vitest tests of the E2E environment and its safety: every schema key is set, the env passes parseEnv and points Razorpay at the simulator, env files cannot override it when scripts/start.mjs or the standalone server loads them, and every harness entry point refuses a database other than forge_e2e.
// Inputs: src/lib/env.ts (source and parseEnv), tests/e2e/support/env.ts, a temporary directory with fake env files, the reset-db script run with refused targets only (it exits before connecting).
// Outputs: assertions; nothing touches a real database.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseEnv, razorpayConfig, resetEnvCache } from "@/lib/env";
import { describeDatabaseTarget } from "@/server/db/target";
import {
  E2E_APP_URL,
  E2E_DB_NAME,
  E2E_MONGODB_URI,
  E2E_RAZORPAY_KEY_ID,
  E2E_RAZORPAY_KEY_SECRET,
  E2E_RAZORPAY_WEBHOOK_SECRET,
  SIM_URL,
} from "../../e2e/support/constants";
import { E2EDatabase } from "../../e2e/support/db";
import { E2E_APP_ENV, E2E_ENV_KEYS, e2eProcessEnv, e2eTargetProblem, INHERITED_SYSTEM_VARIABLES } from "../../e2e/support/env";
import { findProjectRoot, resolveFromProject, runTsxScript } from "../../e2e/support/project";

const root = findProjectRoot(process.cwd());

/** Keys declared in the src/lib/env.ts Zod object (between `const schema = z` and `.superRefine(`). */
function schemaKeysFromSource(): string[] {
  const source = readFileSync(path.join(root, "src", "lib", "env.ts"), "utf8");
  const start = source.indexOf("const schema = z");
  const end = source.indexOf(".superRefine(", start);
  if (start === -1 || end === -1) throw new Error("src/lib/env.ts no longer has `const schema = z ... .superRefine(`: update this test.");
  return [...source.slice(start, end).matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*:/gm)].map((match) => match[1] ?? "");
}

function missingFromE2eEnv(schemaKeys: readonly string[]): string[] {
  const covered = new Set<string>(E2E_ENV_KEYS);
  return schemaKeys.filter((key) => !covered.has(key));
}

afterEach(() => {
  resetEnvCache();
});

describe("E2E app environment", () => {
  it("sets every key of the env schema, and nothing else", () => {
    const schemaKeys = schemaKeysFromSource();
    expect(schemaKeys.length).toBeGreaterThanOrEqual(30);
    expect(new Set(schemaKeys).size).toBe(schemaKeys.length);
    expect(missingFromE2eEnv(schemaKeys)).toEqual([]);
    expect([...E2E_ENV_KEYS].sort()).toEqual([...schemaKeys].sort());
  });

  it("would fail if the schema gained a key the E2E env does not set", () => {
    expect(missingFromE2eEnv([...schemaKeysFromSource(), "NEW_PAYMENT_PROVIDER_KEY"])).toEqual(["NEW_PAYMENT_PROVIDER_KEY"]);
  });

  it("passes parseEnv: production build test mode, forge_e2e, outbox, local storage, the simulator", () => {
    const parsed = parseEnv(E2E_APP_ENV);
    expect(parsed).toMatchObject({
      NODE_ENV: "production",
      FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: true,
      APP_URL: E2E_APP_URL,
      MONGODB_URI: E2E_MONGODB_URI,
      MONGODB_DB_NAME: E2E_DB_NAME,
      EMAIL_TRANSPORT: "outbox",
      STORAGE_DRIVER: "local",
      LOCAL_STORAGE_DIR: ".data/e2e-uploads",
      RAZORPAY_KEY_ID: E2E_RAZORPAY_KEY_ID,
      RAZORPAY_API_BASE_URL: SIM_URL,
      RAZORPAY_CHECKOUT_URL: `${SIM_URL}/v1/checkout.js`,
    });
    for (const key of ["RESEND_API_KEY", "SMTP_HOST", "SMTP_PASSWORD", "S3_BUCKET", "S3_SECRET_KEY", "DEMO_SHOWCASE_PASSWORD", "SUPPORT_EMAIL"] as const) {
      expect(parsed[key], key).toBeUndefined();
    }
  });

  it("uses only obvious fixture credentials and Razorpay TEST keys", () => {
    expect(E2E_APP_ENV.RAZORPAY_KEY_ID).toMatch(/^rzp_test_/);
    expect(E2E_APP_ENV.RAZORPAY_KEY_SECRET).toContain("not_real");
    expect(E2E_APP_ENV.RAZORPAY_WEBHOOK_SECRET).toContain("not_real");
    expect(E2E_APP_ENV.BETTER_AUTH_SECRET).toContain("not-for-production");
    const blank = Object.entries(E2E_APP_ENV).filter(([, value]) => value === "").map(([key]) => key);
    expect(blank).toEqual(expect.arrayContaining(["RESEND_API_KEY", "SMTP_PASSWORD", "S3_ACCESS_KEY", "S3_SECRET_KEY", "DEMO_SHOWCASE_PASSWORD"]));
  });

  it("depends on the production-build test mode and can never be combined with live keys", () => {
    expect(() => parseEnv({ ...E2E_APP_ENV, FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION: "" })).toThrow(/RAZORPAY_API_BASE_URL: must not be set in production/);
    expect(() => parseEnv({ ...E2E_APP_ENV, RAZORPAY_KEY_ID: "rzp_live_FixtureNotReal1" })).toThrow(/can only be used with test keys/);
  });

  it("gives the app a Razorpay config that points at the simulator", () => {
    for (const [key, value] of Object.entries(E2E_APP_ENV)) vi.stubEnv(key, value);
    resetEnvCache();
    expect(razorpayConfig()).toEqual({
      keyId: E2E_RAZORPAY_KEY_ID,
      keySecret: E2E_RAZORPAY_KEY_SECRET,
      webhookSecret: E2E_RAZORPAY_WEBHOOK_SECRET,
      mode: "test",
      apiBaseUrl: SIM_URL,
      checkoutUrl: `${SIM_URL}/v1/checkout.js`,
      checkoutOpen: true,
    });
  });

  it("loading the env files (scripts/start.mjs, the standalone server) keeps the E2E values, including the empty ones", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "forge-e2e-envfiles-"));
    try {
      // Fake values only: what a developer's local files could hold.
      const contents = [
        "MONGODB_URI=mongodb://db.example.invalid:27017/forge",
        "MONGODB_DB_NAME=forge",
        "EMAIL_TRANSPORT=resend",
        "RESEND_API_KEY=re_fixture_not_real",
        "RAZORPAY_KEY_ID=rzp_live_FixtureNotReal1",
        "S3_BUCKET=fixture-bucket",
        "FORGE_E2E_FILE_SENTINEL=loaded",
      ].join("\n");
      for (const name of [".env.production.local", ".env.local", ".env.production", ".env"]) writeFileSync(path.join(dir, name), `${contents}\n`);
      const nextEnvModule = createRequire(resolveFromProject(root, "next/package.json")).resolve("@next/env");
      const keys = ["MONGODB_URI", "MONGODB_DB_NAME", "EMAIL_TRANSPORT", "RESEND_API_KEY", "RAZORPAY_KEY_ID", "S3_BUCKET", "FORGE_E2E_FILE_SENTINEL"];
      const script = [
        `const { loadEnvConfig } = require(${JSON.stringify(nextEnvModule)});`,
        "const quiet = { info() {}, warn() {}, error() {} };",
        "const result = loadEnvConfig(process.cwd(), false, quiet);",
        `const keys = ${JSON.stringify(keys)};`,
        "process.stdout.write(JSON.stringify({ files: result.loadedEnvFiles.map((file) => file.path), values: Object.fromEntries(keys.map((key) => [key, process.env[key]])) }));",
      ].join("\n");
      const child = spawnSync(process.execPath, ["-e", script], { cwd: dir, env: e2eProcessEnv(process.env), encoding: "utf8", timeout: 30_000 });
      expect(child.status, child.stderr).toBe(0);
      const seen = JSON.parse(child.stdout) as { files: string[]; values: Record<string, string | undefined> };
      expect(seen.files).toEqual([".env.production.local", ".env.local", ".env.production", ".env"]);
      expect(seen.values).toEqual({
        MONGODB_URI: E2E_MONGODB_URI,
        MONGODB_DB_NAME: E2E_DB_NAME,
        EMAIL_TRANSPORT: "outbox",
        RESEND_API_KEY: "",
        RAZORPAY_KEY_ID: E2E_RAZORPAY_KEY_ID,
        S3_BUCKET: "",
        FORGE_E2E_FILE_SENTINEL: "loaded",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("child process environment", () => {
  const parent = {
    PATH: "/usr/bin:/bin",
    HOME: "/home/e2e",
    MONGODB_URI: "mongodb://db.example.invalid:27017/forge",
    RAZORPAY_KEY_ID: "rzp_live_FixtureNotReal1",
    SOME_SERVICE_TOKEN: "fixture-token",
    NODE_OPTIONS: "--require ./not-loaded.js",
  };

  it("inherits only allow-listed system variables, then sets every E2E key", () => {
    const env = e2eProcessEnv(parent);
    expect(env.PATH).toBe("/usr/bin:/bin");
    expect(env.HOME).toBe("/home/e2e");
    expect(env.MONGODB_URI).toBe(E2E_MONGODB_URI);
    expect(env.RAZORPAY_KEY_ID).toBe(E2E_RAZORPAY_KEY_ID);
    expect(env).not.toHaveProperty("SOME_SERVICE_TOKEN");
    expect(env).not.toHaveProperty("NODE_OPTIONS");
    expect(Object.keys(env).sort()).toEqual(["HOME", "NEXT_TELEMETRY_DISABLED", "PATH", ...E2E_ENV_KEYS].sort());
    expect(INHERITED_SYSTEM_VARIABLES).not.toContain("NODE_OPTIONS");
  });

  it("adds extras but refuses any database other than forge_e2e", () => {
    expect(e2eProcessEnv(parent, { ADMIN_BOOTSTRAP_PASSWORD: "fixture-password" }).ADMIN_BOOTSTRAP_PASSWORD).toBe("fixture-password");
    expect(() => e2eProcessEnv(parent, { MONGODB_DB_NAME: "forge" })).toThrow(/forge_e2e/);
    expect(() => e2eProcessEnv(parent, { MONGODB_URI: "mongodb://127.0.0.1:27018/forge?replicaSet=rs0" })).toThrow(/refusing/);
  });
});

describe("E2E database target", () => {
  it("accepts exactly forge_e2e on the local dev replica set", () => {
    expect(e2eTargetProblem(E2E_MONGODB_URI, E2E_DB_NAME)).toBeNull();
    expect(describeDatabaseTarget(E2E_MONGODB_URI, E2E_DB_NAME)).toMatchObject({ loopbackOnly: true, database: E2E_DB_NAME, hosts: ["127.0.0.1:27018"] });
  });

  it.each([
    ["the dev database", "mongodb://127.0.0.1:27018/forge?replicaSet=rs0", "forge"],
    ["forge as the database name", E2E_MONGODB_URI, "forge"],
    ["port 27017", "mongodb://127.0.0.1:27017/forge_e2e", E2E_DB_NAME],
    ["a remote host", "mongodb+srv://cluster0.example.invalid/forge_e2e", E2E_DB_NAME],
    ["a missing URI", undefined, E2E_DB_NAME],
    ["a missing database name", E2E_MONGODB_URI, undefined],
  ])("refuses %s", (_label, uri, databaseName) => {
    expect(e2eTargetProblem(uri, databaseName)).toMatch(/refusing/);
  });

  it("E2EDatabase refuses other targets before connecting", () => {
    expect(() => new E2EDatabase("mongodb://127.0.0.1:27018/forge?replicaSet=rs0", "forge")).toThrow(/E2EDatabase: MONGODB_URI must be exactly/);
    expect(() => new E2EDatabase(E2E_MONGODB_URI, "forge")).toThrow(/MONGODB_DB_NAME must be exactly/);
  });

  it("runTsxScript refuses an environment for another database before spawning", async () => {
    const env = { ...e2eProcessEnv(process.env), MONGODB_DB_NAME: "forge_e2e_refusal_probe" };
    await expect(runTsxScript({ root, script: "tests/e2e/support/reset-db.ts", env, label: "probe" })).rejects.toThrow(/refusing any other database/);
  });

  it("reset-db.ts exits with code 2 for a target that is not forge_e2e, before connecting", () => {
    const tsxCli = resolveFromProject(root, "tsx/cli");
    const probes = [
      { MONGODB_DB_NAME: "forge_e2e_refusal_probe" },
      { MONGODB_URI: "mongodb://db.example.invalid:27018/forge_e2e?replicaSet=rs0" },
    ];
    for (const overrides of probes) {
      // Built by hand on purpose: the harness helpers would refuse this environment themselves.
      const env = { ...e2eProcessEnv(process.env), ...overrides };
      const child = spawnSync(process.execPath, [tsxCli, "--tsconfig", "tsconfig.scripts.json", "tests/e2e/support/reset-db.ts"], {
        cwd: root,
        env,
        encoding: "utf8",
        timeout: 60_000,
      });
      expect(child.status, `${child.stdout}\n${child.stderr}`).toBe(2);
      expect(child.stderr).toContain("[e2e:reset-db] Refusing to reset:");
      expect(`${child.stdout}${child.stderr}`).not.toMatch(/dropped|marked as a local development database|database: /);
    }
  }, 120_000);
});
