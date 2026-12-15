// What: the compact "Company and policies" links (§28) on the pages without the site footer, rendered to HTML: sign-in and registration, the setup wizard, the membership pages, the 404 page and /unauthorized.
// Inputs: the Vitest database and environment (no Razorpay keys, so checkout is closed); signed-out visitors and signed-in password accounts.
// Outputs: assertions only: each page links pricing, about, terms, privacy, the refund and shipping policies and contact.
import { createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { describe, expect, it, vi } from "vitest";
import AuthLayout from "@/app/(auth)/layout";
import MembershipLayout from "@/app/membership/layout";
import NotFound from "@/app/not-found";
import OnboardingLayout from "@/app/onboarding/layout";
import UnauthorizedPage from "@/app/unauthorized/page";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setupTestDatabase } from "../../helpers/db";
import { setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";

// The shared next/navigation mock plus the client hooks that client components call.
vi.mock("next/navigation", async () => {
  const { nextNavigationModule } = await import("../../setup/next-mocks");
  const router = {
    back: () => undefined,
    forward: () => undefined,
    refresh: () => undefined,
    push: () => undefined,
    replace: () => undefined,
    prefetch: () => undefined,
  };
  return {
    ...nextNavigationModule,
    useRouter: () => router,
    usePathname: () => "/",
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({}),
  };
});

setupTestDatabase();

// For next/link, which reads the app router from context.
const ROUTER: AppRouterInstance = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
  bfcacheId: "test",
};

/** What the compact footer links (§28): pricing, about, contact and the four policy pages. */
const POLICY_HREFS = ["/pricing", "/about", "/terms", "/privacy", "/refund-policy", "/shipping-policy", "/contact"];

function renderHtml(element: ReactNode): string {
  return renderToString(createElement(AppRouterContext.Provider, { value: ROUTER }, createElement(TooltipProvider, null, element)));
}

function textOf(markup: string): string {
  return markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

/** The hrefs inside the page's "Company and policies" navigation. */
function policyLinks(html: string): string[] {
  const nav = /<nav[^>]*aria-label="Company and policies"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
  return [...nav.matchAll(/href="([^"]*)"/g)].map((match) => match[1] ?? "");
}

function expectPolicyLinks(html: string): void {
  expect(policyLinks(html)).toEqual(expect.arrayContaining(POLICY_HREFS));
}

type Layout = (props: { children: ReactNode; params: Promise<Record<string, string>> }) => ReactNode | Promise<ReactNode>;

async function renderLayout(layout: unknown): Promise<string> {
  const html = renderHtml(await (layout as Layout)({ children: createElement("p", null, "Page content"), params: Promise.resolve({}) }));
  expect(html).toContain("Page content");
  return html;
}

function onPage(pathname: string): void {
  setRequestHeaders({ "x-forge-pathname": pathname, "x-forge-search": "" });
}

async function signedIn(options: Parameters<typeof createPasswordUser>[0]) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

describe("policy links on pages without the site footer", () => {
  it("the sign-in and registration pages", async () => {
    onPage("/login");
    expectPolicyLinks(await renderLayout(AuthLayout));
  });

  it("the setup wizard", async () => {
    await signedIn({ role: "FREELANCER", membership: "none", onboardingCompleted: false });
    onPage("/onboarding");
    expectPolicyLinks(await renderLayout(OnboardingLayout));
  });

  it.each(["none", "active"] as const)("the membership pages (%s membership)", async (membership) => {
    await signedIn({ role: "CLIENT", membership });
    onPage("/membership");
    expectPolicyLinks(await renderLayout(MembershipLayout));
  });

  it("the 404 page, signed out and signed in", async () => {
    onPage("/no-such-page");
    expectPolicyLinks(renderHtml(await NotFound()));

    await signedIn({ role: "FREELANCER", membership: "expired" });
    const html = renderHtml(await NotFound());
    expectPolicyLinks(html);
    // While checkout is closed the way on reads "About membership" (§18).
    expect(html).toContain('href="/membership"');
    expect(textOf(html)).toContain("About membership");
  });

  it("the /unauthorized page, signed out and signed in", async () => {
    onPage("/unauthorized");
    expectPolicyLinks(renderHtml(await UnauthorizedPage()));

    await signedIn({ role: "CLIENT", membership: "none" });
    const html = renderHtml(await UnauthorizedPage());
    expectPolicyLinks(html);
    expect(textOf(html)).toContain("You do not have access to this page");
    expect(textOf(html)).toContain("About membership");
  });
});
