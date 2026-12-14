// What it does: starts the standalone production server (.next/standalone/server.js) the way `next start` behaves: same -p/--port and -H/--hostname flags, same env files (.env.production.local, .env.local, .env.production, .env; variables already set by the platform win), and a relative LOCAL_STORAGE_DIR still means a folder in the project root.
// Inputs: an existing `pnpm build`; optional -p/--port <port> and -H/--hostname <host>. Without -H it binds 0.0.0.0, because container platforms often set HOSTNAME to the container's own name. PORT comes from the flag, then the environment, then 3000.
// Outputs: runs the server in this process; exits 1 when the build is missing or an option is unknown.
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = path.join(root, ".next", "standalone", "server.js");

function fail(message) {
  console.error(`[start] ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
let port;
let hostname;
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  const eq = arg.indexOf("=");
  const flag = eq === -1 ? arg : arg.slice(0, eq);
  const takeValue = () => {
    if (eq !== -1) return arg.slice(eq + 1);
    i += 1;
    if (i >= args.length) fail(`${flag} needs a value.`);
    return args[i];
  };
  if (flag === "-p" || flag === "--port") port = takeValue();
  else if (flag === "-H" || flag === "--hostname") hostname = takeValue();
  else fail(`Unknown option "${arg}". Use -p/--port <port> and -H/--hostname <host>.`);
}
if (port !== undefined && !/^\d+$/.test(port)) fail(`Invalid port "${port}".`);

if (!existsSync(server)) fail("No standalone build found (.next/standalone/server.js). Run `pnpm build` first.");

// Load env files like `next start`; variables already in the environment take precedence.
try {
  const require = createRequire(path.join(root, "package.json"));
  const nextDir = path.dirname(require.resolve("next/package.json"));
  const { loadEnvConfig } = require(require.resolve("@next/env", { paths: [nextDir] }));
  loadEnvConfig(root, false, { info() {}, error: (...m) => console.error(...m) });
} catch {
  // No Next.js install next to the build (for example a copied standalone folder): use the environment as it is.
}

// server.js changes into .next/standalone, which every build replaces. Keep local
// uploads where `next start` keeps them: a relative LOCAL_STORAGE_DIR (default
// .data/uploads, as in src/lib/env.ts) is resolved against the project root.
const storageDir = process.env.LOCAL_STORAGE_DIR?.trim();
process.env.LOCAL_STORAGE_DIR = path.resolve(root, storageDir || path.join(".data", "uploads"));

if (port !== undefined) process.env.PORT = port;
process.env.HOSTNAME = hostname ?? "0.0.0.0";

createRequire(import.meta.url)(server);
