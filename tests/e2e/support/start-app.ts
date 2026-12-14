// What: Playwright webServer command for the app: runs the standalone production server the way production does (`node scripts/start.mjs -p 3200 -H 127.0.0.1`) from an existing `pnpm build`, with the hermetic E2E environment.
// Inputs: an existing `pnpm build` whose .next/standalone matches .next/BUILD_ID (this script never builds) and the dev MongoDB (pnpm db:dev); nothing from the parent environment except allow-listed system variables.
// Outputs: the running server (stdout/stderr inherited); exit code 1 with a clear message when the build is missing or stale, or the database is not running.
import { spawn } from "node:child_process";
import path from "node:path";
import { E2E_APP_HOST, E2E_APP_PORT } from "./constants";
import { e2eProcessEnv } from "./env";
import { assertE2eMongoReachable, findProjectRoot } from "./project";
import { standaloneBuildProblem } from "./standalone";

const LABEL = "[e2e:start-app]";

function fail(message: string): never {
  process.stderr.write(`${LABEL} ${message}\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  const root = findProjectRoot();
  const buildProblem = standaloneBuildProblem(root);
  if (buildProblem) fail(buildProblem);
  try {
    await assertE2eMongoReachable();
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  const env = e2eProcessEnv(process.env);
  const startScript = path.join(root, "scripts", "start.mjs");
  process.stdout.write(
    `${LABEL} standalone server (scripts/start.mjs) on http://${E2E_APP_HOST}:${E2E_APP_PORT} (database forge_e2e, Razorpay simulator)\n`,
  );
  const child = spawn(process.execPath, [startScript, "-p", String(E2E_APP_PORT), "-H", E2E_APP_HOST], {
    cwd: root,
    env,
    stdio: "inherit",
  });

  const forward = (signal: NodeJS.Signals) => {
    if (child.exitCode === null && child.signalCode === null) child.kill(signal);
  };
  process.on("SIGTERM", () => forward("SIGTERM"));
  process.on("SIGINT", () => forward("SIGINT"));
  child.on("error", (error) => fail(`Could not start the standalone server: ${error.message}`));
  child.on("exit", (code, signal) => {
    process.exit(code ?? (signal ? 1 : 0));
  });
}

void main();
