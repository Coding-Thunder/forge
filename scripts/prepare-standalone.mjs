// What it does: completes the standalone production server after `next build` by copying public/ and .next/static/ into .next/standalone/, which `pnpm start` (node .next/standalone/server.js) then serves.
// Inputs: a finished production build in .next/ made with output: "standalone" (next.config.ts).
// Outputs: .next/standalone/public and .next/standalone/.next/static; exits 1 when the standalone server is missing.
import { cpSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const standalone = path.join(root, ".next", "standalone");
const server = path.join(standalone, "server.js");

if (!existsSync(server)) {
  console.error(
    '[prepare-standalone] .next/standalone/server.js is missing. Run `next build` with output: "standalone" (next.config.ts) first.',
  );
  process.exit(1);
}

// Static chunks change with every build: replace them instead of merging, so no stale files are served.
const staticSource = path.join(root, ".next", "static");
const staticTarget = path.join(standalone, ".next", "static");
rmSync(staticTarget, { recursive: true, force: true });
cpSync(staticSource, staticTarget, { recursive: true });

const publicSource = path.join(root, "public");
const publicTarget = path.join(standalone, "public");
if (existsSync(publicSource)) {
  rmSync(publicTarget, { recursive: true, force: true });
  cpSync(publicSource, publicTarget, { recursive: true });
}

console.log("[prepare-standalone] Copied .next/static and public into .next/standalone. Start it with `pnpm start`.");
