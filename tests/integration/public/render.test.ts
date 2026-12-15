import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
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
import { toClientViewer } from "@/components/layout/client-viewer";
import { CHECKOUT_CLOSED_NOTE } from "@/components/billing/copy";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { DRAFT_NOTICE_TITLE } from "@/components/marketing/draft-notice";
import { TooltipProvider } from "@/components/ui/tooltip";
import { startSupportViewAction } from "@/server/actions/support-view";
import { getViewer } from "@/server/auth/viewer";
import { resetEnvCache } from "@/lib/env";
import { clearCache } from "@/server/cache";
import { createCategory, createClientUser, createDemoMetadata, createJob, createPlatformSettings, createSkill } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, requestFrom, signIn } from "../auth/helpers";

/**
 * The public site rendered to HTML the way the app shell hosts it (router,
 * tooltip and viewer providers): real figures from the settings and the
 * database, real-only counts on marketing pages (§17), the draft notice on
 * the legal pages, and no purchase or send controls where they do not apply.
 */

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

function onPage(pathname: string, search = ""): void {
  setRequestHeaders({ "x-forge-pathname": pathname, "x-forge-search": search });
}

function textOf(markup: string): string {
  return markup
    .replace(/<script[^>]*>[\s\S]*?<\/script>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ");
}

/** A page element as HTML and plain text, inside the providers the app shell renders. */
async function renderHtml(element: ReactNode): Promise<{ html: string; text: string }> {
  const viewer = await getViewer();
  const html = renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: ROUTER },
      createElement(
        TooltipProvider,
        null,
        createElement(ViewerProvider, { viewer: toClientViewer(viewer) } as ComponentProps<typeof ViewerProvider>, element),
      ),
    ),
  );
  return { html, text: textOf(html) };
}

function pageInput(searchParams: Record<string, string> = {}) {
  return { params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) };
}

async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

/** Two real open jobs in web development, one demo job in design, nothing in writing. */
async function marketplace() {
  const client = (await createClientUser())._id;
  const demoClient = (await createClientUser({ isDemo: true }))._id;
  const web = await createCategory({ name: "Web development", slug: "web-development", order: 10 });
  const design = await createCategory({ name: "Design", slug: "design", order: 20 });
  await createCategory({ name: "Writing", slug: "writing", order: 30 });
  const react = await createSkill({ name: "React", slug: "react", category: web._id });
  const figma = await createSkill({ name: "Figma", slug: "figma", category: design._id });
  await createJob({ client, category: web._id, skills: [react._id] });
  await createJob({ client, category: web._id, skills: [react._id] });
  await createJob({ client: demoClient, isDemo: true, category: design._id, skills: [figma._id] });
}

const FORBIDDEN_PLAN_WORDS = /\bPro\b|\bPremium\b|\bFree plan\b/;

describe("home page", () => {
  it("presents FORGE with real-only category counts, prices from the settings and structured data", async () => {
    await marketplace();
    onPage("/");
    const { html, text } = await renderHtml(await HomePage());

    expect(text).toContain("Build. Connect. Earn.");
    expect(text).toContain("Join as a freelancer");
    expect(text).toContain("Hire talent");
    expect(html).toContain('href="/register?role=freelancer"');
    expect(html).toContain('href="/register?role=client"');
    expect(html).toContain('href="/jobs?category=web-development"');
    expect(html).toContain('action="/jobs"');
    // Real jobs only: the design category has a demo job and shows no count.
    expect(text).toContain("2 open jobs");
    expect(text).not.toMatch(/\b1 open job\b/);
    expect(text).toContain("₹99");
    expect(text).toContain("₹799");
    expect(html).toContain('href="/pricing"');
    expect(text).not.toMatch(FORBIDDEN_PLAN_WORDS);

    const structured = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
      (match) => JSON.parse(match[1] ?? "null") as { "@type": string; url: string },
    );
    expect(structured.map((item) => item["@type"])).toEqual(["Organization", "WebSite"]);
    expect(structured[1]?.url).toBe("http://localhost:3000/");
    expect(html).not.toContain("SearchAction");
  });

  it("names the next step when the marketplace is empty", async () => {
    onPage("/");
    const { text } = await renderHtml(await HomePage());
    expect(text).toContain("Build. Connect. Earn.");
    expect(text).toContain("Categories are being set up");
    expect(text).toContain("No open jobs yet");
    expect(text).toContain("No freelancer profiles to show yet");
    expect(text).not.toMatch(/\d+ open jobs?\b/);
  });
});

describe("categories page", () => {
  it("lists categories with skills, real-only counts and links into the marketplace", async () => {
    await marketplace();
    onPage("/categories");
    const { html, text } = await renderHtml(await CategoriesPage());
    for (const name of ["Web development", "Design", "Writing", "React", "Figma"]) expect(text).toContain(name);
    expect(text).toContain("2 open jobs");
    expect(text).not.toMatch(/\b1 open job\b/);
    expect(html).toContain('href="/jobs?category=web-development&amp;skills=react"');
    expect(html).toContain('href="/jobs?category=design"');
    expect(html).toContain('href="/freelancers?category=design"');
  });
});

describe("pricing page", () => {
  it("shows the membership terms from the default settings", async () => {
    onPage("/pricing");
    const { html, text } = await renderHtml(await PricingPage());
    for (const phrase of [
      "₹99",
      "₹799",
      "₹79 for each of your first 2 monthly payments, then ₹99 a month",
      "Save ₹389 (32%) compared with 12 monthly payments of ₹99",
      "Works out at ₹66.58 a month",
      "No tax is added at checkout.",
      "Razorpay",
    ]) {
      expect(text).toContain(phrase);
    }
    expect(html).toContain('href="/register"');
    expect(html).not.toContain('href="/membership?plan=');
    expect(text).not.toMatch(FORBIDDEN_PLAN_WORDS);
  });

  it("follows a change of prices", async () => {
    await createPlatformSettings({ pricing: { monthly: 14900, introMonthly: 14900, annual: 149900 } });
    onPage("/pricing");
    const { text } = await renderHtml(await PricingPage());
    expect(text).toContain("₹149");
    expect(text).toContain("₹1,499");
    expect(text).toContain("Save ₹289 (16%) compared with 12 monthly payments of ₹149");
    expect(text).toContain("Works out at ₹124.92 a month");
    expect(text).not.toContain("for each of your first");
    expect(text).not.toContain("₹99");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  it("sends an account without membership to /membership with the plan, and offers staff no purchase", async () => {
    // Checkout open: test keys in a test process (fixture values, never real keys).
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_pricingpage");
    vi.stubEnv("RAZORPAY_KEY_SECRET", "pricing-page-secret-for-tests");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "pricing-page-webhook-secret-for-tests");
    resetEnvCache();
    await signedIn({ role: "FREELANCER", membership: "expired" });
    onPage("/pricing");
    const expired = await renderHtml(await PricingPage());
    expect(expired.html).toContain('href="/membership?plan=MONTHLY"');
    expect(expired.html).toContain('href="/membership?plan=ANNUAL"');

    await signedIn({ role: "ADMIN" });
    const staff = await renderHtml(await PricingPage());
    expect(staff.html).not.toContain('href="/membership?plan=');
    expect(staff.html).not.toContain('href="/register"');
    expect(staff.text).toContain("Staff accounts do not need a membership.");
  });

  it("offers no plan button and says checkout is not open yet while payments are not configured (§18)", async () => {
    await signedIn({ role: "FREELANCER", membership: "expired" });
    onPage("/pricing");
    const closed = await renderHtml(await PricingPage());
    expect(closed.html).not.toContain('href="/membership?plan=');
    expect(closed.text).toContain(CHECKOUT_CLOSED_NOTE);
    expect(closed.text).not.toMatch(/choose a plan|try again/i);
  });
});

describe("company and legal pages", () => {
  it.each([
    ["/terms", TermsPage],
    ["/privacy", PrivacyPage],
    ["/refund-policy", RefundPolicyPage],
    ["/shipping-policy", ShippingPolicyPage],
  ] as const)("%s shows the draft notice until a Super Admin marks the legal pages reviewed", async (path, Page) => {
    onPage(path);
    const { text } = await renderHtml(await Page());
    expect(text).toContain(DRAFT_NOTICE_TITLE);
    expect(text).not.toMatch(/escrow (protects|holds|keeps)|payment protection (for|on) every|guaranteed payouts? (for|on)/i);
    // The default seller name is the brand, not a legal name.
    expect(text).not.toContain("Legal name");

    await createPlatformSettings({ legal: { reviewed: true } });
    const reviewed = await renderHtml(await Page());
    expect(reviewed.text).not.toContain(DRAFT_NOTICE_TITLE);
  });

  it("show the business details a Super Admin entered", async () => {
    await createPlatformSettings({
      billing: { sellerName: "Forge Marketplace Private Limited", sellerAddress: "12 Residency Road, Bengaluru 560025" },
      support: { email: "help@forge.test" },
    });
    onPage("/refund-policy");
    const { html, text } = await renderHtml(await RefundPolicyPage());
    expect(text).toContain("Forge Marketplace Private Limited");
    expect(text).toContain("12 Residency Road, Bengaluru 560025");
    expect(html).toContain('href="mailto:help@forge.test"');
  });

  it("the about page explains the sample data in a linkable section only while demo data is disclosed", async () => {
    await createPlatformSettings({ features: { demoMode: true } });
    onPage("/about");
    // Demo mode on, but no demo data in the database (every production database): nothing simulated to disclose.
    const empty = await renderHtml(await AboutPage());
    expect(empty.html).not.toContain('id="demo-data"');
    expect(empty.text).not.toMatch(/sample data|sample profiles|simulated/i);

    await createDemoMetadata({ status: "COMPLETE" });
    clearCache();
    const demo = await renderHtml(await AboutPage());
    expect(demo.html).toContain('id="demo-data"');
    expect(demo.text).toContain("FORGE is currently showing a simulated marketplace.");

    await createPlatformSettings({ features: { demoMode: false } });
    const real = await renderHtml(await AboutPage());
    expect(real.html).not.toContain('id="demo-data"');
    expect(real.text).not.toMatch(/sample data|sample profiles|simulated/i);
  });

  it.each([
    ["/terms", TermsPage],
    ["/privacy", PrivacyPage],
  ] as const)("%s has a sample-data section only while demo data is disclosed", async (path, Page) => {
    await createPlatformSettings({ features: { demoMode: true } });
    onPage(path);
    const empty = await renderHtml(await Page());
    expect(empty.html).not.toContain('id="sample-data"');
    expect(empty.text).not.toMatch(/sample data|sample profiles|sample-data notice/i);

    await createDemoMetadata({ status: "COMPLETE" });
    clearCache();
    const demo = await renderHtml(await Page());
    expect(demo.html).toContain('id="sample-data"');
    expect(demo.text).toMatch(/sample profiles/i);

    await createPlatformSettings({ features: { demoMode: false } });
    const real = await renderHtml(await Page());
    expect(real.html).not.toContain('id="sample-data"');
  });
});

describe("contact page", () => {
  it("shows the form and the business details from the settings", async () => {
    onPage("/contact", "?topic=billing");
    const { html, text } = await renderHtml(await ContactPage(pageInput({ topic: "billing" })));
    for (const field of ["name", "email", "message"]) expect(html).toContain(`name="${field}"`);
    expect(text).toContain("Topic");
    expect(text).toContain("Send message");
    // "FORGE" is the default seller name: a brand, not a legal name, so no legal name row (§28).
    expect(text).not.toContain("Legal name");
    expect(html).not.toContain("Support view is read-only");

    await createPlatformSettings({
      billing: { sellerName: "Forge Marketplace Private Limited", gstin: "29AAPFU0939F1ZV" },
      support: { email: "help@forge.test", phone: "+91 80 4000 1234" },
    });
    const entered = await renderHtml(await ContactPage(pageInput({ topic: "billing" })));
    expect(entered.text).toContain("Legal name Forge Marketplace Private Limited");
    expect(entered.text).toContain("29AAPFU0939F1ZV");
    expect(entered.text).toContain("+91 80 4000 1234");
    expect(entered.html).toContain('href="mailto:help@forge.test"');
  });

  it("disables sending during a support view", async () => {
    const target = await createPasswordUser({ role: "CLIENT" });
    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);
    requestFrom("198.51.100.62");
    expect(
      await startSupportViewAction({ userId: target.userId, reason: "The member asked how to reach the support team." }),
    ).toMatchObject({ ok: true });
    onPage("/contact");
    const { html } = await renderHtml(await ContactPage(pageInput()));
    expect(html).toContain("Support view is read-only");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
  });
});

describe("explore page", () => {
  it("shows members the categories, trending skills and latest jobs, demo jobs included while demo mode is on", async () => {
    await marketplace();
    await createPlatformSettings({ features: { demoMode: true } });
    await signedIn({ role: "FREELANCER", membership: "active" });
    onPage("/explore");
    const { html, text } = await renderHtml(await ExplorePage());
    expect(text).toContain("2 open jobs");
    expect(text).toContain("1 open job");
    expect(text).toContain("No open jobs right now");
    expect(html).toContain('href="/jobs?skills=react"');
    expect(html).toContain('href="/jobs?skills=figma"');
    expect(text).toContain("Latest jobs");
  });
});
