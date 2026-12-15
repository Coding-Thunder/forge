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
import { CHECKOUT_CLOSED_NOTE, CHECKOUT_CLOSED_VISITOR_NOTE } from "@/components/billing/copy";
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
    // No Razorpay keys here, so checkout is closed: the trust section never describes payments as working (§18).
    expect(text).toContain("How FORGE handles accounts, support access and payments.");
    expect(text).toContain("Membership payments will go through Razorpay once checkout opens.");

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
    // Checkout is closed (no Razorpay keys): visitors are not asked to choose a membership (§18).
    expect(text).toContain("You can create an account and set up your profile now; membership checkout is not open yet.");
    expect(text).not.toContain("choose a membership");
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
    // The badge names the offer, not the regular price beside it; checkout is closed here, and visitors are told so.
    expect(text).toContain("First 2 months ₹79 each");
    expect(text).not.toContain("Introductory price");
    expect(text).toContain(CHECKOUT_CLOSED_VISITOR_NOTE);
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

  /** Sample disclosures on (demo mode and a completed batch), with sample jobs leading ("most") or genuine jobs leading ("some"). */
  async function discloseSamples(share: "most" | "some"): Promise<void> {
    await createPlatformSettings({ features: { demoMode: true } });
    await createDemoMetadata({ status: "COMPLETE" });
    await createJob({ isDemo: true });
    if (share === "some") {
      await createJob();
      await createJob();
    }
    clearCache();
  }

  /** The `<section>` with this id as HTML and text (sections on these pages do not nest). */
  function sectionOf(html: string, id: string): { html: string; text: string } {
    const inner = new RegExp(`<section[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</section>`).exec(html)?.[1];
    expect(inner, `section #${id}`).toBeDefined();
    return { html: inner ?? "", text: textOf(inner ?? "") };
  }

  // Public copy calls seeded content "Sample", never by a technical name (§17).
  const TECHNICAL_WORDS = /demo|seed|batch|showcase|fake|simulated/i;

  it.each([
    ["/about", AboutPage],
    ["/terms", TermsPage],
    ["/privacy", PrivacyPage],
  ] as const)("%s says nothing about samples while the sample disclosures are off", async (path, Page) => {
    await createPlatformSettings({ features: { demoMode: true } });
    onPage(path);
    // Demo mode on, but no completed sample batch (a database that was never seeded): nothing to disclose.
    const empty = await renderHtml(await Page());
    expect(empty.html).not.toContain('id="sample-content"');
    expect(empty.text).not.toMatch(/\bsamples?\b|simulated/i);

    // Samples in the database but "Show demo data" off: they are hidden, and so is the disclosure.
    await createDemoMetadata({ status: "COMPLETE" });
    await createJob({ isDemo: true });
    await createPlatformSettings({ features: { demoMode: false } });
    clearCache();
    const off = await renderHtml(await Page());
    expect(off.html).not.toContain('id="sample-content"');
    expect(off.text).not.toMatch(/\bsamples?\b|simulated/i);
  });

  // Sample accounts never confirmed an email address, so the trust point speaks of real accounts while samples are on show.
  it("the about page's email point speaks of real accounts only while samples are on show", async () => {
    await createPlatformSettings({ features: { demoMode: true } });
    onPage("/about");
    const before = (await renderHtml(await AboutPage())).text;
    expect(before).toContain("Accounts confirm their email address before they pay for a membership");
    expect(before).not.toContain("Real accounts confirm");
    // Checkout is closed here (no Razorpay keys), so the payments point is in the future tense.
    expect(before).toContain("Membership payments will go through Razorpay once checkout opens.");

    await discloseSamples("most");
    const shown = (await renderHtml(await AboutPage())).text;
    expect(shown).toContain("Real accounts confirm their email address before they pay for a membership");
  });

  describe.each(["most", "some"] as const)("while the sample disclosures say %s", (share) => {
    const opening = `${share === "most" ? "Most" : "Some"} of the profiles, jobs and activity on FORGE are samples that FORGE generated`;
    const otherOpening = `${share === "most" ? "Some" : "Most"} of the profiles`;

    it("the about page explains sample content at #sample-content", async () => {
      await discloseSamples(share);
      onPage("/about");
      const { html } = await renderHtml(await AboutPage());
      expect(html).not.toContain('id="demo-data"');
      const section = sectionOf(html, "sample-content").text;
      expect(section).toContain("Sample profiles and jobs");
      expect(section).toContain(`FORGE is new. ${opening} to show how the marketplace works. Each sample is marked “Sample”.`);
      expect(section).not.toContain(otherOpening);
      expect(section).toContain("Members can browse samples, but they can’t apply to, hire, message, invite, save, review or pay them.");
      expect(section).toContain("Sample ratings, reviews and completed work aren’t anyone’s track record or earnings.");
      expect(section).toContain("Sample profiles and companies aren’t real people or businesses. They hold no one’s personal data");
      expect(section).toContain("email addresses that can’t receive mail");
      expect(section).toContain("Genuine listings are shown first, and samples are retired as genuine activity grows.");
      expect(section).not.toMatch(TECHNICAL_WORDS);
    });

    it("the terms state what samples are and link to the explanation", async () => {
      await discloseSamples(share);
      onPage("/terms");
      const { html } = await renderHtml(await TermsPage());
      expect(html).toContain('href="#sample-content"');
      const section = sectionOf(html, "sample-content");
      expect(section.text).toContain("Sample content");
      expect(section.text).toContain(opening);
      expect(section.text).not.toContain(otherOpening);
      expect(section.text).toContain("Samples are not offers of work or services, and sample profiles and companies are not real people or businesses.");
      expect(section.text).toContain("Members can browse samples but cannot apply to, hire, message, invite, save, review or pay them.");
      expect(section.text).toContain("Nothing on a sample can be accepted, bought or relied on, including its ratings, reviews and completed work.");
      expect(section.text).toContain("FORGE may remove samples at any time.");
      expect(section.html).toContain('href="/about#sample-content"');
      expect(section.text).not.toMatch(TECHNICAL_WORDS);
    });

    it("the privacy policy says samples hold no one's personal data and names the notice cookie", async () => {
      await discloseSamples(share);
      onPage("/privacy");
      const { html, text } = await renderHtml(await PrivacyPage());
      expect(html).toContain('href="#sample-content"');
      const section = sectionOf(html, "sample-content");
      expect(section.text).toContain("Sample profiles, companies, jobs, reviews and messages are generated by FORGE");
      expect(section.text).toContain("they contain no one’s personal data");
      expect(section.text).toContain("any likeness to a real person or business is a coincidence");
      expect(section.text).toContain("Sample profiles and companies show initials instead of photos or logos");
      expect(section.text).toContain("FORGE does not use members’ personal data to make samples");
      expect(section.html).toContain('href="/about#sample-content"');
      expect(section.text).not.toMatch(TECHNICAL_WORDS);
      expect(text).toContain("A sample-content notice cookie remembers that you closed the notice");
    });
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
