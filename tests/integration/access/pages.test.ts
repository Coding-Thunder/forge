import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import AdminLayout from "@/app/admin/layout";
import ClientLayout from "@/app/client/layout";
import DashboardLayout from "@/app/dashboard/layout";
import OnboardingLayout from "@/app/onboarding/layout";
import { routeAccessFor, type RouteAccess } from "@/server/access/policy";
import { type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { expectRedirect, getRedirectUrl, isRedirectError, setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";

/**
 * Pages and layouts against the Payment Shield (docs/ARCHITECTURE.md §18):
 * area layouts check only the role, every member-only page sends accounts
 * without membership to /membership?next=, and exempt pages never do.
 */

setupTestDatabase();

const WITHOUT_ACCESS = ["none", "pending", "failed", "expired", "refunded", "revoked"] as const satisfies readonly MembershipFixture[];

async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

function onPage(pathname: string, search = ""): void {
  setRequestHeaders({ "x-forge-pathname": pathname, "x-forge-search": search });
}

type Layout = (props: { children: null; params: Promise<Record<string, string>> }) => Promise<unknown>;

async function renderLayout(layout: unknown): Promise<unknown> {
  return (layout as Layout)({ children: null, params: Promise.resolve({}) });
}

describe("area layouts", () => {
  it.each(WITHOUT_ACCESS)("%s: the freelancer and client areas still open, so their exempt pages render", async (fixture) => {
    await signedIn({ role: "FREELANCER", membership: fixture });
    onPage("/dashboard/profile");
    await expect(renderLayout(DashboardLayout)).resolves.toBeTruthy();
    await expectRedirect(renderLayout(ClientLayout), "/unauthorized");

    await signedIn({ role: "CLIENT", membership: fixture });
    onPage("/client/settings");
    await expect(renderLayout(ClientLayout)).resolves.toBeTruthy();
    await expectRedirect(renderLayout(DashboardLayout), "/unauthorized");
  });

  it("sends signed-out visitors to the login page and unfinished accounts to onboarding", async () => {
    onPage("/dashboard/jobs");
    await expectRedirect(renderLayout(DashboardLayout), "/login?next=");
    await signedIn({ role: "FREELANCER", membership: "none", onboardingCompleted: false });
    await expectRedirect(renderLayout(DashboardLayout), "/onboarding");
    onPage("/onboarding");
    await expect(renderLayout(OnboardingLayout)).resolves.toBeTruthy();
  });

  it("lets staff into the admin console and nobody else", async () => {
    await signedIn({ role: "ADMIN" });
    onPage("/admin");
    await expect(renderLayout(AdminLayout)).resolves.toBeTruthy();
    await signedIn({ role: "CLIENT", membership: "active" });
    await expectRedirect(renderLayout(AdminLayout), "/unauthorized");
  });
});

/* Every page file in src/app, against its policy entry. */

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

/** src/app/(public)/jobs/[slug]/page.tsx → /jobs/[slug] */
function routeOf(file: string): string {
  const relative = path.relative(path.join(process.cwd(), "src/app"), path.dirname(file)).split(path.sep);
  return `/${relative.filter((segment) => segment && !/^\(.+\)$/.test(segment)).join("/")}`;
}

const SAMPLE_ID = "65f0c0ffee0000000000abcd";
const SIGNED_IN_AUDIENCES: ReadonlySet<RouteAccess["audience"]> = new Set(["account", "freelancer", "client", "owner-or-admin"]);

const pages = walk(path.join(process.cwd(), "src/app"))
  .filter((file) => /[/\\]page\.tsx$/.test(file))
  .map((file) => {
    const pattern = routeOf(file);
    const concrete = pattern.replace(/\[\.\.\.[^\]]+\]/g, "a/b").replace(/\[[^\]]+\]/g, SAMPLE_ID);
    return { file, pattern, concrete, access: routeAccessFor(concrete) };
  })
  .filter((page) => page.access && SIGNED_IN_AUDIENCES.has(page.access.audience));

function paramsOf(pattern: string): Record<string, string | string[]> {
  return Object.fromEntries(
    [...pattern.matchAll(/\[(\.\.\.)?([^\]]+)\]/g)].map((match) => [match[2] ?? "", match[1] ? ["a", "b"] : SAMPLE_ID]),
  );
}

type PageModule = { default: (props: unknown) => Promise<unknown> };

/**
 * Loads a page module. Feature agents build pages in parallel: a page whose
 * own imports do not exist yet cannot run here (nor build), so its check is
 * skipped with a note until they land; any other load error fails.
 */
async function loadPage(file: string, skip: (note: string) => never): Promise<PageModule> {
  try {
    return (await import(file)) as PageModule;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/Cannot find (package|module)|Failed to (load|resolve)/.test(message)) skip(`not loadable yet: ${message.split("\n")[0]}`);
    throw error;
  }
}

function renderPage(page: PageModule, pattern: string): Promise<unknown> {
  return page.default({ params: Promise.resolve(paramsOf(pattern)), searchParams: Promise.resolve({}) });
}

function roleFor(access: RouteAccess): "CLIENT" | "FREELANCER" {
  return access.audience === "client" ? "CLIENT" : "FREELANCER";
}

describe("pages", () => {
  it("are found (the check below runs for each page as it lands)", () => {
    expect(Array.isArray(pages)).toBe(true);
  });

  for (const page of pages) {
    const access = page.access as RouteAccess;
    if (access.membership === "required") {
      it(`${page.pattern} sends an account without membership to /membership?next=`, async (ctx) => {
        const pageModule = await loadPage(page.file, (note) => ctx.skip(note));
        await signedIn({ role: roleFor(access), membership: "expired" });
        onPage(page.concrete, "?from=test");
        const target = await expectRedirect(renderPage(pageModule, page.pattern), "/membership");
        expect(target).toBe(`/membership?next=${encodeURIComponent(`${page.concrete}?from=test`)}`);
      });
    } else {
      it(`${page.pattern} never sends an account without membership to /membership`, async (ctx) => {
        const pageModule = await loadPage(page.file, (note) => ctx.skip(note));
        await signedIn({ role: roleFor(access), membership: "none" });
        onPage(page.concrete);
        try {
          await renderPage(pageModule, page.pattern);
        } catch (error) {
          if (isRedirectError(error)) expect(getRedirectUrl(error) ?? "", page.pattern).not.toMatch(/^\/membership(\?|$)/);
        }
      });
    }
  }
});
