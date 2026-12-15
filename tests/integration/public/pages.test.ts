import { isValidElement, type JSXElementConstructor } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import AboutPage from "@/app/(public)/about/page";
import CategoriesPage from "@/app/(public)/categories/page";
import ContactPage from "@/app/(public)/contact/page";
import ExplorePage from "@/app/(public)/explore/page";
import HomePage from "@/app/(public)/page";
import PricingPage from "@/app/(public)/pricing/page";
import PrivacyPage from "@/app/(public)/privacy/page";
import RefundPolicyPage from "@/app/(public)/refund-policy/page";
import ShippingPolicyPage from "@/app/(public)/shipping-policy/page";
import TermsPage from "@/app/(public)/terms/page";
import { CHECKOUT_CLOSED_NOTE } from "@/components/billing/copy";
import { ContactForm } from "@/components/marketing/contact-form";
import { PricingPlans } from "@/components/marketing/pricing-plans";
import { sampleMarketplaceNotice } from "@/components/marketplace/sample-copy";
import { AlertDescription } from "@/components/ui/alert";
import { resetEnvCache } from "@/lib/env";
import { startSupportViewAction } from "@/server/actions/support-view";
import { logger } from "@/server/logger";
import { clearCache } from "@/server/cache";
import { createDemoMetadata, createJob, createPlatformSettings, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { expectRedirect, setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, requestFrom, signIn } from "../auth/helpers";

/**
 * The public site's pages (F1) against the Payment Shield (§18): the
 * marketing and company pages render for everyone, signed in or not, with or
 * without a membership; /explore is for members only.
 */

setupTestDatabase();

const WITHOUT_ACCESS = ["none", "pending", "failed", "expired"] as const satisfies readonly MembershipFixture[];

interface PageInput {
  params: Promise<Record<string, never>>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

type PublicPage = (props: PageInput) => Promise<unknown>;

function input(searchParams: Record<string, string | string[] | undefined> = {}): PageInput {
  return { params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) };
}

function onPage(pathname: string, search = ""): void {
  setRequestHeaders({ "x-forge-pathname": pathname, "x-forge-search": search });
}

async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

/** Props of every element of `type` in a rendered (not yet resolved) server component tree. */
function findElements<P>(node: unknown, type: JSXElementConstructor<P>): P[] {
  const found: P[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!isValidElement(value)) return;
    const props = value.props as Record<string, unknown>;
    if (value.type === type) found.push(props as P);
    for (const prop of Object.values(props)) visit(prop);
  };
  visit(node);
  return found;
}

let errorSpy: MockInstance<typeof logger.error>;

beforeEach(() => {
  errorSpy = vi.spyOn(logger, "error");
});

/** Page sections that could not be loaded (each logs "public.section_failed"). */
function failedSections(): string[] {
  return errorSpy.mock.calls
    .filter(([event]) => event === "public.section_failed")
    .map(([, context]) => String((context as { section?: unknown } | undefined)?.section));
}

const PUBLIC_PAGES: [string, PublicPage][] = [
  ["/", HomePage],
  ["/categories", CategoriesPage],
  ["/pricing", PricingPage],
  ["/about", AboutPage],
  ["/contact", ContactPage],
  ["/terms", TermsPage],
  ["/privacy", PrivacyPage],
  ["/refund-policy", RefundPolicyPage],
  ["/shipping-policy", ShippingPolicyPage],
];

describe.each(PUBLIC_PAGES)("%s", (path, Page) => {
  it("renders for visitors", async () => {
    onPage(path);
    await expect(Page(input())).resolves.toBeTruthy();
    expect(failedSections()).toEqual([]);
  });

  it.each(WITHOUT_ACCESS)("renders for an account with membership %s", async (membership) => {
    await signedIn({ role: "CLIENT", membership });
    onPage(path);
    await expect(Page(input())).resolves.toBeTruthy();
    expect(failedSections()).toEqual([]);
  });
});

describe("/explore", () => {
  it("sends visitors to sign in", async () => {
    onPage("/explore");
    const target = await expectRedirect(ExplorePage(), "/login");
    expect(target).toBe(`/login?next=${encodeURIComponent("/explore")}`);
  });

  it.each(WITHOUT_ACCESS)("sends an account with membership %s to /membership", async (membership) => {
    await signedIn({ role: "FREELANCER", membership });
    onPage("/explore");
    const target = await expectRedirect(ExplorePage(), "/membership");
    expect(target).toBe(`/membership?next=${encodeURIComponent("/explore")}`);
  });

  it.each([
    { role: "FREELANCER", membership: "active" },
    { role: "CLIENT", membership: "complimentary" },
    { role: "ADMIN", membership: "none" },
  ] as const)("renders for role $role with membership $membership", async ({ role, membership }) => {
    await signedIn({ role, membership });
    onPage("/explore");
    await expect(ExplorePage()).resolves.toBeTruthy();
    expect(failedSections()).toEqual([]);
  });
});

describe("/pricing", () => {
  async function renderPricing() {
    onPage("/pricing");
    const tree = await PricingPage();
    const plans = findElements(tree, PricingPlans);
    expect(plans).toHaveLength(1);
    const notes = findElements(tree, AlertDescription).map((props) => props.children);
    return { plans: plans[0], notes };
  }

  it("shows the prices from the current settings", async () => {
    await createPlatformSettings({ pricing: { monthly: 14900, introMonthly: 9900, introPeriods: 1, annual: 119900 } });
    const { plans } = await renderPricing();
    expect(plans?.pricing).toMatchObject({
      monthly: { price: 14900 },
      annual: { price: 119900 },
      intro: { price: 9900, periods: 1 },
      annualSavings: 12 * 14900 - 119900,
    });

    await createPlatformSettings({ pricing: { monthly: 19900, introMonthly: 19900, annual: 199900 } });
    const { plans: changed } = await renderPricing();
    expect(changed?.pricing).toMatchObject({ monthly: { price: 19900 }, annual: { price: 199900 }, intro: null });
  });

  it("says how many listings are samples, before any price, only while the sample disclosures are on", async () => {
    const most = sampleMarketplaceNotice("most").body;
    const some = sampleMarketplaceNotice("some").body;
    await createPlatformSettings({ features: { demoMode: true } });
    // Demo mode on, but no completed sample batch: nothing to disclose.
    expect((await renderPricing()).notes).not.toContain(some);

    await createDemoMetadata({ status: "COMPLETE" });
    await createJob({ isDemo: true });
    clearCache();
    expect((await renderPricing()).notes).toContain(most);

    // Genuine jobs now lead: the note says "some".
    await createJob();
    await createJob();
    clearCache();
    const shared = (await renderPricing()).notes;
    expect(shared).toContain(some);
    expect(shared).not.toContain(most);

    await createPlatformSettings({ features: { demoMode: false } });
    const off = (await renderPricing()).notes;
    expect(off).not.toContain(most);
    expect(off).not.toContain(some);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  it("offers each viewer the right call to action", async () => {
    // Checkout open: test keys in a test process (fixture values, never real keys).
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_pricingactions");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "pricing-actions-secret-for-tests");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "pricing-actions-webhook-secret-for-tests");
    resetEnvCache();
    expect((await renderPricing()).plans?.cta).toMatchObject({
      audience: "visitor",
      plans: { MONTHLY: { href: "/register" }, ANNUAL: { href: "/register" } },
    });

    await signedIn({ role: "FREELANCER", membership: "expired" });
    expect((await renderPricing()).plans?.cta).toMatchObject({
      audience: "needs-membership",
      plans: { MONTHLY: { href: "/membership?plan=MONTHLY" }, ANNUAL: { href: "/membership?plan=ANNUAL" } },
    });

    await signedIn({ role: "CLIENT", membership: "active" });
    expect((await renderPricing()).plans?.cta).toMatchObject({
      audience: "member",
      plans: null,
      manage: { href: "/client/payments" },
    });

    await signedIn({ role: "ADMIN" });
    expect((await renderPricing()).plans?.cta).toMatchObject({ audience: "staff", plans: null, manage: null });
  });

  it("offers no purchase while checkout is closed, and says so", async () => {
    await signedIn({ role: "FREELANCER", membership: "expired" });
    expect((await renderPricing()).plans?.cta).toMatchObject({ audience: "needs-membership", plans: null, manage: null, note: CHECKOUT_CLOSED_NOTE });
  });
});

describe("/contact", () => {
  it("preselects the topic from the query string", async () => {
    onPage("/contact", "?topic=billing");
    const [form] = findElements(await ContactPage(input({ topic: "billing" })), ContactForm);
    expect(form).toMatchObject({ defaultTopic: "BILLING" });
    expect(form?.defaultName).toBeUndefined();
    expect(form?.defaultEmail).toBeUndefined();

    const [unknownTopic] = findElements(await ContactPage(input({ topic: "refunds" })), ContactForm);
    expect(unknownTopic?.defaultTopic).toBeUndefined();
  });

  it("fills in the name and email of a signed-in sender", async () => {
    const user = await signedIn({ role: "CLIENT", membership: "none", fullName: "Kabir Das" });
    onPage("/contact");
    const [form] = findElements(await ContactPage(input()), ContactForm);
    expect(form).toMatchObject({ defaultName: "Kabir Das", defaultEmail: user.email });
  });

  it("does not fill in the viewed account's details during a support view", async () => {
    const target = await createPasswordUser({ role: "CLIENT", fullName: "Kabir Das" });
    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);
    requestFrom("198.51.100.61");
    expect(
      await startSupportViewAction({ userId: target.userId, reason: "The member asked how to reach the support team." }),
    ).toMatchObject({ ok: true });
    onPage("/contact");
    const [form] = findElements(await ContactPage(input()), ContactForm);
    expect(form?.defaultName).toBeUndefined();
    expect(form?.defaultEmail).toBeUndefined();
  });
});
