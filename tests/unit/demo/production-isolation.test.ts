import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Static checks of the production marketplace seed's boundaries (owner
 * decision 2026-12-15): the app never imports it, it never calls the
 * destructive demo services or deletes anything, its writes go only to its
 * own batch record and to inserts, and the demo:* scripts stay local only.
 */

const ROOT = path.resolve(__dirname, "../../..");
const read = (relative: string) => readFileSync(path.join(ROOT, relative), "utf8");

/** Source without comments (so the doc comments that name forbidden calls do not count). */
function code(relative: string): string {
  return read(relative)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

function sourceFiles(relative: string): string[] {
  const dir = path.join(ROOT, relative);
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...sourceFiles(path.relative(ROOT, full)));
    else if (/\.(ts|tsx)$/.test(entry)) files.push(path.relative(ROOT, full));
  }
  return files;
}

describe("production seed boundaries", () => {
  it("is never imported by the app and is not exported from @/server/seed", () => {
    // Anything under src/ outside the seed itself (pages, components, actions, services, instrumentation, the proxy).
    const app = sourceFiles("src").filter((file) => !file.startsWith(path.join("src", "server", "seed") + path.sep));
    expect(app).toContain(path.join("src", "server", "services", "settings", "demo.ts"));
    const importers = app.filter((file) => /seed\/production(-world)?["']/.test(read(file)));
    expect(importers).toEqual([]);
    expect(code("src/server/seed/index.ts")).not.toMatch(/production/);
  });

  it("never calls the destructive demo services, deletes or writes settings", () => {
    const source = code("src/server/seed/production.ts");
    for (const forbidden of [
      "removeDemoDocuments",
      "settleRunningBatches",
      "failInterruptedBatch",
      "startBatch",
      "failBatch",
      "completeBatch",
      "runSeed",
      "runGenerate",
      "runReset",
      "seedDemoData",
      "generateAdditionalDemoData",
      "resetDemoData",
      "assertSafeForDestructiveOperation",
      "createShowcaseAccounts",
      "repairShowcaseCredentials",
      "getPlatformSettings",
      "updatePlatformSettings",
      "ensurePlatformSettingsDocument",
      "markDatabaseEnvironment",
      "deleteMany",
      "deleteOne",
      "findOneAndDelete",
      "findByIdAndDelete",
      "dropDatabase",
      "dropCollection",
      "updateMany",
      "replaceOne",
      "findOneAndReplace",
      "findByIdAndUpdate",
      "insertOne",
      "insertMany",
      ".save(",
      "bulkWrite",
      "syncIndexes",
      "createIndexes",
      "getAuth",
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    // The only updates and creates are on its own batch record (filtered on its claim).
    const updates = source.match(/[\w.]+\.(updateOne|findOneAndUpdate|create)\(/g) ?? [];
    expect(updates.length).toBeGreaterThan(0);
    for (const call of updates) expect(call).toMatch(/^DemoMetadataModel\.(updateOne|findOneAndUpdate|create)\($/);
    expect(source).toContain("assertProductionSeedTarget");
  });

  it("writes batches insert-only", () => {
    const source = code("src/server/seed/write.ts");
    for (const forbidden of ["deleteMany", "deleteOne", "updateOne", "updateMany", "replaceOne", "findOneAndUpdate", "findOneAndDelete", "bulkWrite"]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    const world = code("src/server/seed/production-world.ts");
    expect(world).not.toMatch(/@\/server\/(models|db)\//);
  });

  it("runs only through its own script, guarded before and after connecting", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts["marketplace:seed-production"]).toBe(
      "tsx --tsconfig tsconfig.scripts.json --env-file-if-exists=.env.local scripts/seed-production.ts",
    );
    const script = code("scripts/seed-production.ts");
    const main = script.slice(script.indexOf("async function main"));
    const guard = main.indexOf("guardScriptTarget(SCRIPT, { remoteAllowed: true })");
    const connect = main.indexOf("await connectDB()");
    const target = main.indexOf("assertProductionSeedTarget(");
    const dispatch = main.indexOf("dispatch(args)");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(connect);
    expect(connect).toBeLessThan(target);
    expect(target).toBeLessThan(dispatch);
    expect(script).toContain('const SCRIPT = "marketplace:seed-production"');
    // The demo:* scripts stay local only.
    expect(code("scripts/demo.ts")).toContain("guardScriptTarget(`demo:${command}`, { remoteAllowed: false })");
  });
});
