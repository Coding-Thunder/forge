// What: checks that the standalone production server in .next/standalone belongs to the last build before the E2E harness starts it with `node scripts/start.mjs`.
// Inputs: the project root (reads .next/BUILD_ID, .next/standalone/server.js, .next/standalone/.next/BUILD_ID and .next/standalone/.next/static/<BUILD_ID>/).
// Outputs: null when the standalone server is ready, otherwise a message that names the problem and the command that fixes it (never builds or copies anything itself).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

function readBuildId(file: string): string | null {
  if (!existsSync(file)) return null;
  const value = readFileSync(file, "utf8").trim();
  return value.length > 0 ? value : null;
}

/**
 * Why the standalone server cannot serve the E2E suite, or null when it can.
 *
 * `pnpm build` runs `next build` (which writes .next/BUILD_ID and the server
 * in .next/standalone with its own copy of the BUILD_ID) and then
 * scripts/prepare-standalone.mjs (which copies .next/static, whose build
 * manifest lives in a folder named after the BUILD_ID, into the standalone
 * folder). A mismatch means the standalone server or its static files come
 * from an older build, so the suite would test stale code or load pages
 * without their scripts and styles.
 */
export function standaloneBuildProblem(root: string): string | null {
  const nextDir = path.join(root, ".next");
  const standalone = path.join(nextDir, "standalone");
  const rebuild = "Build the app with `pnpm build` (next build, then scripts/prepare-standalone.mjs) and run the E2E suite again. The harness never builds by itself: other processes share .next/.";

  const buildId = readBuildId(path.join(nextDir, "BUILD_ID"));
  if (!buildId) return `No production build found (.next/BUILD_ID is missing). ${rebuild}`;

  if (!existsSync(path.join(standalone, "server.js"))) {
    return `The standalone server is missing (.next/standalone/server.js). ${rebuild}`;
  }

  const standaloneBuildId = readBuildId(path.join(standalone, ".next", "BUILD_ID"));
  if (standaloneBuildId !== buildId) {
    return `The standalone server in .next/standalone is older than the last build (BUILD_ID ${standaloneBuildId ?? "missing"}, the build is ${buildId}). ${rebuild}`;
  }

  if (!existsSync(path.join(standalone, ".next", "static", buildId))) {
    return `The static files of the last build were not copied into .next/standalone (.next/standalone/.next/static/${buildId} is missing). Run \`node scripts/prepare-standalone.mjs\` (or \`pnpm build\`), then run the E2E suite again.`;
  }
  return null;
}
