// What: Playwright webServer command for the app: runs `next start -H 127.0.0.1 -p 3200` from an existing production build with the hermetic E2E environment.
// Inputs: an existing production build (.next/BUILD_ID; this script never builds) and the dev MongoDB (pnpm db:dev); nothing from the parent environment except allow-listed system variables.
// Outputs: the running server (stdout/stderr inherited); exit code 1 with a clear message when the build or the database is missing.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { E2E_APP_HOST, E2E_APP_PORT } from "./constants";
import { e2eProcessEnv } from "./env";
import { assertE2eMongoReachable, findProjectRoot, resolveFromProject } from "./project";

const LABEL = "[e2e:start-app]";

function fail(message: string): never {
  process.stderr.write(`${LABEL} ${message}\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  const root = findProjectRoot();
  if (!existsSync(path.join(root, ".next", "BUILD_ID"))) {
    fail(
      "No production build found (.next/BUILD_ID is missing). Build the app first with `pnpm build`, then run the E2E suite again. The harness never builds by itself: other processes share .next/.",
    );
  }
  try {
    await assertE2eMongoReachable();
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  const env = e2eProcessEnv(process.env);
  const nextCli = resolveFromProject(root, "next/dist/bin/next");
  process.stdout.write(`${LABEL} next start on http://${E2E_APP_HOST}:${E2E_APP_PORT} (database forge_e2e, Razorpay simulator)\n`);
  const child = spawn(process.execPath, [nextCli, "start", "-H", E2E_APP_HOST, "-p", String(E2E_APP_PORT)], {
    cwd: root,
    env,
    stdio: "inherit",
  });

  const forward = (signal: NodeJS.Signals) => {
    if (child.exitCode === null && child.signalCode === null) child.kill(signal);
  };
  process.on("SIGTERM", () => forward("SIGTERM"));
  process.on("SIGINT", () => forward("SIGINT"));
  child.on("error", (error) => fail(`Could not start next: ${error.message}`));
  child.on("exit", (code, signal) => {
    process.exit(code ?? (signal ? 1 : 0));
  });
}

void main();
