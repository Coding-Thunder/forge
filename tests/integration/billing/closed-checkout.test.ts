// What: the closed membership checkout (§18, §21) rendered to HTML: the setup wizard's membership step, /membership for an active member, the payment status page of a failed checkout, the checkout panel and both billing pages.
// Inputs: the Vitest database and environment, which hold no Razorpay keys, so checkout is closed (one contrast case stubs fixture test keys); signed-in password accounts with each kind of membership.
// Outputs: assertions only: the closed note shows, nothing invites a purchase, a renewal or a retry, and every pay button is disabled.
import { cloneElement, createElement, isValidElement, type ComponentProps, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { describe, expect, it, vi } from "vitest";
import MembershipPage from "@/app/membership/page";
import MembershipStatusPage from "@/app/membership/status/page";
import { CHECKOUT_CLOSED_NOTE } from "@/components/billing/copy";
import { MembershipBilling } from "@/components/billing/membership-billing";
import { MembershipCheckout, type MembershipCheckoutProps } from "@/components/billing/membership-checkout";
import { toClientViewer } from "@/components/layout/client-viewer";
import { PATHS, toRoute } from "@/components/layout/nav";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { MembershipStep } from "@/components/onboarding/membership-step";
import { TooltipProvider } from "@/components/ui/tooltip";
import { isPaymentsConfigured, resetEnvCache } from "@/lib/env";
import { onboardingStepPath } from "@/lib/validation/onboarding";
import { getViewer, requireViewer } from "@/server/auth/viewer";
import { TransactionModel } from "@/server/models/transaction";
import { getMembershipOverview } from "@/server/services/billing/membership";
import { getMembershipStepData } from "@/server/services/onboarding/state";
import { daysFromNow, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, grantMembership, signIn } from "../auth/helpers";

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

/**
 * `node` with each <MembershipCheckout> replaced by the tree that async server
 * component returns, as the server renderer would do (renderToString cannot
 * run async components). The wizard step and /membership render it among
 * their children.
 */
async function withCheckoutRendered(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map((child: ReactNode) => withCheckoutRendered(child)));
  if (!isValidElement<{ children?: ReactNode }>(node)) return node;
  if (node.type === MembershipCheckout) return MembershipCheckout(node.props as MembershipCheckoutProps);
  const { children } = node.props;
  if (children === undefined) return node;
  const rendered = await withCheckoutRendered(children);
  return Array.isArray(rendered) ? cloneElement(node, undefined, ...(rendered as ReactNode[])) : cloneElement(node, undefined, rendered);
}

async function signedIn(
  role: "CLIENT" | "FREELANCER",
  membership: MembershipFixture,
  pathname: string,
  options: { onboardingCompleted?: boolean } = {},
) {
  const user = await createPasswordUser({ role, membership, emailVerified: true, ...options });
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

/**
 * The calls to action §18 rules out while checkout is closed, in any letter
 * case: join, choose a plan, renew (buttons, titles and sentences such as
 * "Renew to keep access" or "You can renew now"), buy ("You can buy your next
 * period from …": checkout may still be closed on that date) and retry ("You
 * can try again below").
 */
const PURCHASE_INVITATION =
  /become a member|choose a plan|renew membership|renew your membership|renew (?:to|now|below)\b|you can buy|buy your next period|try again/i;

function expectClosed({ html, text }: { html: string; text: string }): void {
  expect(text).toContain("Checkout is not open yet");
  expect(text).toContain(CHECKOUT_CLOSED_NOTE);
  expect(text).not.toMatch(PURCHASE_INVITATION);
  const buttons = payButtons(html);
  expect(buttons.length).toBeGreaterThan(0);
  for (const button of buttons) expect(button).toMatch(/\sdisabled=""/);
}

const noParams = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };

describe("closed membership checkout", () => {
  it("is the state of a deployment without Razorpay keys", () => {
    expect(isPaymentsConfigured()).toBe(false);
  });

  it.each([
    ["onboarding", "none"],
    ["membership", "none"],
    ["onboarding", "failed"],
    ["membership", "failed"],
    ["membership", "expired"],
    ["membership", "pending"],
  ] as const)("the %s checkout (%s membership) says so and keeps every pay button disabled", async (context, membership) => {
    await signedIn("FREELANCER", membership, context === "onboarding" ? "/onboarding" : "/membership");
    expectClosed(await renderHtml(await MembershipCheckout({ next: toRoute(PATHS.freelancer.home), context })));
  });

  it("still explains a failed checkout, without asking to try again", async () => {
    await signedIn("CLIENT", "failed", "/membership");
    const { text } = await renderHtml(await MembershipCheckout({ next: toRoute(PATHS.client.home), context: "membership" }));
    expect(text).toContain("Your last checkout did not complete");
    expect(text).toContain("The bank declined the payment.");
    expect(text).not.toMatch(/try again/i);
  });

  it.each(["none", "failed"] as const)("the setup wizard's membership step (%s membership) says so and keeps every pay button disabled", async (membership) => {
    await signedIn("FREELANCER", membership, "/onboarding", { onboardingCompleted: false });
    const viewer = await requireViewer({ allowIncompleteOnboarding: true, membership: "exempt" });
    // The props the wizard passes on step 9 (src/app/onboarding/page.tsx).
    const step = MembershipStep({
      role: "FREELANCER",
      email: viewer.email,
      emailVerified: viewer.emailVerified,
      membership: viewer.membership,
      data: await getMembershipStepData(),
      readOnly: false,
      backHref: toRoute(onboardingStepPath(8)),
    });
    const rendered = await renderHtml(await withCheckoutRendered(step));
    expectClosed(rendered);
    expect(rendered.text).toContain("What your membership unlocks");
    expect(rendered.text).toContain("Choose your membership");
  });

  it.each(["active", "complimentary"] as const)("/membership (%s membership) tells the member that renewal opens once payments do", async (membership) => {
    await signedIn("CLIENT", membership, "/membership");
    const rendered = await renderHtml(await withCheckoutRendered(await MembershipPage(noParams)));
    expectClosed(rendered);
    expect(rendered.text).toContain("Your membership is active until");
    expect(rendered.text).toContain(
      "You can carry on where you left off. Membership checkout is not open yet, so renewal opens once payments do.",
    );
    expect(rendered.text).toContain("Manage membership");
  });

  it("the payment status page of a failed checkout leads to the membership page instead of a retry", async () => {
    const user = await signedIn("FREELANCER", "failed", "/membership/status");
    const checkout = await TransactionModel.findOne({ user: user.userId, kind: "SUBSCRIPTION_PAYMENT", status: "FAILED" }).orFail().lean();
    const tx = checkout._id.toHexString();
    const { html, text } = await renderHtml(await MembershipStatusPage({ ...noParams, searchParams: Promise.resolve({ tx }) }));
    expect(text).toContain("The payment did not go through");
    expect(text).toContain("The bank declined the payment.");
    expect(text).toContain("Go to membership");
    expect(text).toContain("Contact support");
    expect(text).not.toMatch(PURCHASE_INVITATION);
    expect(html).toContain('href="/membership?next=');
  });

  it.each([
    ["FREELANCER", "expired", PATHS.freelancer.subscription],
    ["FREELANCER", "failed", PATHS.freelancer.subscription],
    ["CLIENT", "none", PATHS.client.payments],
  ] as const)("the %s billing page (%s membership) shows the plans without inviting a purchase", async (role, membership, path) => {
    await signedIn(role, membership, path);
    const viewer = await requireViewer({ membership: "exempt" });
    const rendered = await renderHtml(await MembershipBilling({ viewer, billingPath: toRoute(path) }));
    expectClosed(rendered);
    expect(rendered.text).toContain("Membership plans");
    // The summary says why instead of offering "Choose a plan" or "Renew membership".
    expect(rendered.text).toContain(`${CHECKOUT_CLOSED_NOTE} The prices and terms are below.`);
  });

  it.each([
    ["CLIENT", "active", PATHS.client.payments],
    ["FREELANCER", "complimentary", PATHS.freelancer.subscription],
  ] as const)("the %s billing page (%s membership) offers no renewal", async (role, membership, path) => {
    await signedIn(role, membership, path);
    const viewer = await requireViewer({ membership: "exempt" });
    // Inside the 31-day renewal window: with checkout open this member could renew now.
    expect(viewer.membership).toMatchObject({ status: "ACTIVE", renewalDueSoon: false });
    expect((await getMembershipOverview(viewer)).renewal.allowed).toBe(true);
    const rendered = await renderHtml(await MembershipBilling({ viewer, billingPath: toRoute(path) }));
    expectClosed(rendered);
    expect(rendered.text).toContain("Membership plans");
  });

  // Outside the 31-day renewal window (a complimentary grant of several months, an annual membership): with checkout
  // open the panel would say from which date the next period can be bought.
  it("/membership (complimentary membership with 90 days left) gives no date to buy the next period from", async () => {
    const user = await signedIn("CLIENT", "complimentary", "/membership");
    await grantMembership(user.userId, { source: "COMPLIMENTARY", environment: "NONE", currentPeriodEnd: daysFromNow(90) });
    const viewer = await requireViewer({ membership: "exempt" });
    expect(viewer.membership).toMatchObject({ status: "ACTIVE", source: "COMPLIMENTARY" });
    expect((await getMembershipOverview(viewer)).renewal.allowed).toBe(false);
    const rendered = await renderHtml(await withCheckoutRendered(await MembershipPage(noParams)));
    expectClosed(rendered);
    expect(rendered.text).not.toMatch(/buy your next period/i);
    expect(rendered.text).toContain("Membership checkout is not open yet, so renewal opens once payments do.");
  });

  it("the FREELANCER billing page (annual membership with 300 days left) gives no date to buy the next period from", async () => {
    const user = await signedIn("FREELANCER", "active", PATHS.freelancer.subscription);
    await grantMembership(user.userId, { plan: "ANNUAL", currentPeriodEnd: daysFromNow(300) });
    const viewer = await requireViewer({ membership: "exempt" });
    expect(viewer.membership).toMatchObject({ status: "ACTIVE", plan: "ANNUAL" });
    expect((await getMembershipOverview(viewer)).renewal.allowed).toBe(false);
    const billingPage = () => MembershipBilling({ viewer, billingPath: toRoute(PATHS.freelancer.subscription) });
    const rendered = await renderHtml(await billingPage());
    expectClosed(rendered);
    expect(rendered.text).not.toMatch(/buy your next period/i);

    // The contrast: once checkout opens (fixture test keys), the same page gives the date.
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_closedcheckout");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "closed-checkout-secret-for-tests");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "closed-checkout-webhook-secret-for-tests");
    resetEnvCache();
    expect(isPaymentsConfigured()).toBe(true);
    expect((await renderHtml(await billingPage())).text).toContain("You can buy your next period from");
  });

  it("the billing page of a membership that ends in 2 days says renewal opens once payments do", async () => {
    const user = await signedIn("FREELANCER", "active", PATHS.freelancer.subscription);
    await grantMembership(user.userId, { currentPeriodEnd: daysFromNow(2) });
    const viewer = await requireViewer({ membership: "exempt" });
    expect(viewer.membership).toMatchObject({ status: "ACTIVE", renewalDueSoon: true });
    const rendered = await renderHtml(await MembershipBilling({ viewer, billingPath: toRoute(PATHS.freelancer.subscription) }));
    expectClosed(rendered);
    expect(rendered.text).toContain("Your membership ends on");
    expect(rendered.text).toContain("Membership checkout is not open yet, so renewal opens once payments do.");
  });
});
