import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { standaloneBuildProblem } from "../../e2e/support/standalone";

/** tests/e2e/support/start-app.ts refuses to start a standalone server that does not belong to the last build. */

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "forge-standalone-check-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(relativePath: string, content = ""): void {
  const file = path.join(root, relativePath);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** What `pnpm build` leaves behind for build `id`. */
function completeBuild(id: string): void {
  write(".next/BUILD_ID", id);
  write(".next/static/" + id + "/_buildManifest.js");
  write(".next/standalone/server.js");
  write(".next/standalone/.next/BUILD_ID", id);
  write(".next/standalone/.next/static/" + id + "/_buildManifest.js");
}

describe("standaloneBuildProblem", () => {
  it("accepts a complete pnpm build", () => {
    completeBuild("build-a");
    expect(standaloneBuildProblem(root)).toBeNull();
  });

  it("refuses when there is no build", () => {
    expect(standaloneBuildProblem(root)).toMatch(/No production build found .*pnpm build/);
  });

  it("refuses when the standalone server is missing", () => {
    write(".next/BUILD_ID", "build-a");
    expect(standaloneBuildProblem(root)).toMatch(/standalone server is missing .*pnpm build/);
  });

  it("refuses a standalone server from an older build", () => {
    completeBuild("build-a");
    write(".next/BUILD_ID", "build-b");
    expect(standaloneBuildProblem(root)).toMatch(/older than the last build \(BUILD_ID build-a, the build is build-b\)/);
  });

  it("refuses when the static files were not copied for this build (next build without prepare-standalone)", () => {
    completeBuild("build-a");
    rmSync(path.join(root, ".next/standalone/.next/static"), { recursive: true, force: true });
    expect(standaloneBuildProblem(root)).toMatch(/prepare-standalone\.mjs/);

    write(".next/standalone/.next/static/build-old/_buildManifest.js");
    expect(standaloneBuildProblem(root)).toMatch(/static\/build-a is missing/);
  });
});
