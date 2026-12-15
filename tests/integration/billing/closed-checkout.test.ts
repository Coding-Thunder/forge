// What: the closed membership checkout (§18) rendered to HTML on the wizard's membership step, /membership and both billing pages.
// Inputs: the Vitest database and environment, which hold no Razorpay keys, so checkout is closed; signed-in password accounts.
// Outputs: assertions only: the closed note shows, no page invites a purchase, and every pay button is disabled.
import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { describe, expect, it, vi } from "vitest";
import { CHECKOUT_CLOSED_NOTE } from "@/components/billing/copy";
import { MembershipBilling } from "@/components/billing/membership-billing";
import { MembershipCheckout } from "@/components/billing/membership-checkout";
import { toClientViewer } from "@/components/layout/client-viewer";
import { PATHS, toRoute } from "@/components/layout/nav";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { isPaymentsConfigured } from "@/lib/env";
import { getViewer, requireViewer } from "@/server/auth/viewer";
import type { MembershipFixture } from "../../factories";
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
    usePathname: () => "/membership",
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

function textOf(markup: string): string {
  return markup
    .replace(/<script[^>]*>[\s\S]*?<\/script>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** An element tree as HTML and text, inside the providers the app shell renders. */
async function renderHtml(element: ReactNode): Promise<{ html: string; text: string }> {
  const viewer = await getViewer();
  const html = renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: ROUTER },
      createElement(
        TooltipProvider,
        null,
        createElement(ViewerProvider, { viewer: viewer ? toClientViewer(viewer) : null } as ComponentProps<typeof ViewerProvider>, element),
      ),
    ),
  );
  return { html, text: textOf(html) };
}

async function signedIn(role: "CLIENT" | "FREELANCER", membership: MembershipFixture, pathname: string) {
  const user = await createPasswordUser({ role, membership, emailVerified: true });
  await signIn(user.email);
  setRequestHeaders({ "x-forge-pathname": pathname, "x-forge-search": "" });
  return user;
}

/** The opening tags of the buttons whose text starts with "Pay ". */
function payButtons(html: string): string[] {
  return [...html.matchAll(/(<button[^>]*>)((?:(?!<\/button>)[\s\S])*)<\/button>/g)]
    .filter((match) => textOf(match[2] ?? "").trim().startsWith("Pay "))
    .map((match) => match[1] ?? "");
}

function expectClosed({ html, text }: { html: string; text: string }): void {
  expect(text).toContain("Checkout is not open yet");
  expect(text).toContain(CHECKOUT_CLOSED_NOTE);
  expect(text).not.toMatch(/Choose a plan|Try again|Become a member/);
  const buttons = payButtons(html);
  expect(buttons.length).toBeGreaterThan(0);
  for (const button of buttons) expect(button).toMatch(/\sdisabled=""/);
}

describe("closed membership checkout", () => {
  it("is the state of a deployment without Razorpay keys", () => {
    expect(isPaymentsConfigured()).toBe(false);
  });

  it.each(["onboarding", "membership"] as const)("%s checkout says so and keeps every pay button disabled", async (context) => {
    await signedIn("FREELANCER", "none", context === "onboarding" ? "/onboarding" : "/membership");
    expectClosed(await renderHtml(await MembershipCheckout({ next: toRoute(PATHS.freelancer.home), context })));
  });

  it.each([
    ["FREELANCER", "expired", PATHS.freelancer.subscription],
    ["CLIENT", "none", PATHS.client.payments],
  ] as const)("the %s billing page (%s membership) shows the plans without inviting a purchase", async (role, membership, path) => {
    await signedIn(role, membership, path);
    const viewer = await requireViewer({ membership: "exempt" });
    const rendered = await renderHtml(await MembershipBilling({ viewer, billingPath: toRoute(path) }));
    expectClosed(rendered);
    expect(rendered.text).toContain("Membership plans");
    expect(rendered.text).not.toContain("Renew your membership");
  });
});
