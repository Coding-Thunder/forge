import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { routeAccessFor } from "@/server/access/policy";
import { exemptLiterals, findCalls, stripComments } from "../access/source-scan";

/**
 * The dashboards are member-only (Payment Shield, §18): their pages call the
 * role guard with its default membership rule before loading anything, the
 * policy lists both routes as "required", and the dashboard services are
 * reached only through those two pages. F9 code never decides access itself.
 */

const ROOT = process.cwd();
const SERVICE_DIR = "src/server/services/dashboards";

const PAGES = [
  { file: "src/app/dashboard/page.tsx", route: "/dashboard", role: "FREELANCER", audience: "freelancer", service: "getFreelancerDashboard" },
  { file: "src/app/client/dashboard/page.tsx", route: "/client/dashboard", role: "CLIENT", audience: "client", service: "getClientDashboard" },
] as const;

const SERVICES = PAGES.map((page) => page.service);

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(relative);
    return /\.(ts|tsx)$/.test(entry.name) ? [relative] : [];
  });
}

function read(file: string): string {
  return readFileSync(path.join(ROOT, file), "utf8");
}

const F9_FILES = [
  ...sourceFiles(SERVICE_DIR),
  ...sourceFiles("src/components/dashboard"),
  ...sourceFiles("src/app/client/dashboard"),
  "src/app/dashboard/page.tsx",
  "src/app/dashboard/loading.tsx",
];

interface ServiceImport {
  file: string;
  module: string;
  typeOnly: boolean;
}

/** Static and dynamic imports of the dashboard services from outside their folder. */
function serviceImports(): ServiceImport[] {
  const found: ServiceImport[] = [];
  for (const file of sourceFiles("src")) {
    if (file.startsWith(`${SERVICE_DIR}/`)) continue;
    const code = stripComments(read(file));
    for (const match of code.matchAll(/\b(?:import|export)\s+(type\s+)?[^;]*?\bfrom\s*["'](@\/server\/services\/dashboards[^"']*)["']/g)) {
      found.push({ file, module: match[2] ?? "", typeOnly: Boolean(match[1]) });
    }
    for (const match of code.matchAll(/\b(?:import|require)\s*\(\s*["'](@\/server\/services\/dashboards[^"']*)["']/g)) {
      found.push({ file, module: match[1] ?? "", typeOnly: false });
    }
  }
  return found.sort((a, b) => a.file.localeCompare(b.file));
}

describe("dashboard access", () => {
  it.each(PAGES)("lists $route as a member-only $audience page", ({ route, audience }) => {
    expect(routeAccessFor(route)).toMatchObject({ kind: "page", audience, membership: "required" });
  });

  it.each(PAGES)("$file checks role and membership before loading the dashboard", ({ file, role, service }) => {
    const source = read(file);
    const guards = findCalls(source, ["requireRole", "requireViewer", "requireActor", "getViewer"]);
    expect(guards).toHaveLength(1);
    expect(guards[0]?.callee).toBe("requireRole");
    // One argument, no options: the guard's default membership rule ("required") applies.
    expect(guards[0]?.args.trim()).toBe(`"${role}"`);

    const loads = findCalls(source, SERVICES);
    expect(loads.map((call) => [call.callee, call.args.trim()])).toEqual([[service, "viewer"]]);
    expect(loads[0]?.index ?? -1).toBeGreaterThan(guards[0]?.index ?? Number.POSITIVE_INFINITY);
  });

  it("reaches the dashboard services only through the two member pages", () => {
    const imports = serviceImports();
    const valueImports = imports.filter((entry) => !entry.typeOnly);
    expect(valueImports).toEqual([
      { file: "src/app/client/dashboard/page.tsx", module: "@/server/services/dashboards", typeOnly: false },
      { file: "src/app/dashboard/page.tsx", module: "@/server/services/dashboards", typeOnly: false },
    ]);
    for (const entry of imports.filter((item) => item.typeOnly)) {
      expect(entry.module, entry.file).toBe("@/server/services/dashboards/types");
    }

    const callers = sourceFiles("src")
      .filter((file) => !file.startsWith(`${SERVICE_DIR}/`))
      .filter((file) => findCalls(read(file), SERVICES).length > 0)
      .sort();
    expect(callers).toEqual(["src/app/client/dashboard/page.tsx", "src/app/dashboard/page.tsx"]);
  });

  it("never opts out of the membership requirement or decides access itself", () => {
    for (const file of F9_FILES) {
      const code = stripComments(read(file));
      expect(exemptLiterals(code), file).toEqual([]);
      expect(code, file).not.toMatch(/models\/subscription|SubscriptionModel|\bhasAccess\b/);
      expect(code, file).not.toMatch(/["']use cache["']|\bcacheLife\b|\bcacheTag\b|\bupdateTag\b/);
    }
  });
});
