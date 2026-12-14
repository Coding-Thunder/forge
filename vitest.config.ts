import { fileURLToPath } from "node:url";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

/**
 * Vitest configuration (unit + integration tests; Playwright owns tests/e2e).
 *
 * - One MongoDB replica set (installed `mongod`, never downloaded) is started
 *   by tests/setup/global-setup.ts; every test file gets its own database
 *   (tests/setup/test-env.ts).
 * - `pool: "forks"` + `isolate: true`: each test file runs in a fresh child
 *   process, so module-level state (the Mongoose connection cache, env cache,
 *   TTL cache) can never leak between files and per-file databases stay
 *   independent.
 * - `server-only` resolves to a no-op shim; `@/` comes from tsconfig paths.
 */

const fromRoot = (relativePath: string) => fileURLToPath(new URL(relativePath, import.meta.url));

export default defineConfig({
  plugins: [tsconfigPaths({ root: fromRoot("./"), projects: ["tsconfig.json"] })],
  resolve: {
    alias: {
      "server-only": fromRoot("./scripts/shims/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/e2e/**", "**/node_modules/**"],
    globalSetup: ["tests/setup/global-setup.ts"],
    setupFiles: ["tests/setup/test-env.ts"],
    pool: "forks",
    isolate: true,
    fileParallelism: true,
    // The development machine has 16 GB of RAM shared with parallel agents.
    maxWorkers: 4,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    teardownTimeout: 60_000,
    unstubEnvs: true,
    restoreMocks: true,
  },
});
