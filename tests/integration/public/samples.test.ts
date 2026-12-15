import { cloneElement, createElement, isValidElement, type ComponentProps, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { describe, expect, it, vi } from "vitest";
import ExplorePage from "@/app/(public)/explore/page";
import FreelancerProfilePage from "@/app/(public)/freelancers/[username]/page";
import FreelancersPage from "@/app/(public)/freelancers/page";
import ApplyPage from "@/app/(public)/jobs/[slug]/apply/page";
import JobPage from "@/app/(public)/jobs/[slug]/page";
import JobsPage from "@/app/(public)/jobs/page";
import HomePage from "@/app/(public)/page";
import FindWorkPage from "@/app/dashboard/jobs/page";
import MembershipPage from "@/app/membership/page";
import { MembershipBilling } from "@/components/billing/membership-billing";
import { MembershipCheckout, type MembershipCheckoutProps } from "@/components/billing/membership-checkout";
import { toClientViewer } from "@/components/layout/client-viewer";
import { DemoEnvironmentBanner } from "@/components/layout/demo-environment-banner";
import { PATHS, toRoute } from "@/components/layout/nav";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import {
  SAMPLE_CLIENT,
  SAMPLE_JOB_NOTE,
  SAMPLE_LISTING,
  SAMPLE_NO_MATCHES,
  SAMPLE_PROFILE,
  SAMPLE_PROFILE_NO_REVIEWS,
  SAMPLE_PROFILE_NOTE,
  SAMPLE_REVIEW,
  SAMPLE_SITE_NOTICE,
  SAMPLE_TOOLTIP,
  sampleMarketplaceNotice,
} from "@/components/marketplace/sample-copy";
import { MembershipStep } from "@/components/onboarding/membership-step";
import { TooltipProvider } from "@/components/ui/tooltip";
import { onboardingStepPath } from "@/lib/validation/onboarding";
import { getViewer, requireViewer } from "@/server/auth/viewer";
import { clearCache } from "@/server/cache";
import { toObjectId } from "@/server/db/dto";
import { UserModel, type UserDocument } from "@/server/models/user";
import { getMembershipStepData } from "@/server/services/onboarding/state";
import {
  createContract,
  createDemoMetadata,
  createFreelancerProfile,
  createFreelancerUser,
  createJob,
  createPlatformSettings,
  createReview,
  createSkill,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";

/**
 * How seeded samples look in the marketplace (docs/ARCHITECTURE.md §17, owner
 * decision 2026-12-15), rendered to HTML the way the app shell hosts the
 * pages: every sample carries its own "Sample" label (from its `isDemo`, never
 * inside a heading or a link), what the seed invented about people who do not
 * exist stays off the page, real members get a note instead of an action, and
 * the site notice, the page descriptions and the note before every purchase
 * say "most" or "some" while the sample disclosures are on. Public copy calls
 * them samples, never by a technical name.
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

/** What every "Sample" label carries, so the HTML shows where each one is. */
const LABEL = `title="${SAMPLE_TOOLTIP}"`;

/** Technical names public copy never gives samples. */
const TECHNICAL_WORDS = /\b(demo|seed|seeded|batch|showcase|fake|simulated)\b/i;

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
 * run async components).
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

async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

const noParams = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };

/** "Show demo data" on and a completed sample batch: the sample disclosures are on (§17). Clears the cached share. */
async function discloseSamples(): Promise<void> {
  await createPlatformSettings({ features: { demoMode: true } });
  await createDemoMetadata({ status: "COMPLETE" });
  clearCache();
}

/** "Show demo data" on but no completed batch: samples are listed, the disclosures are off. */
async function samplesWithoutDisclosure(): Promise<void> {
  await createPlatformSettings({ features: { demoMode: true } });
  clearCache();
}

function labelsIn(html: string): number {
  return html.split(LABEL).length - 1;
}

/** The contents of every `<tag>` element (elements of one tag do not nest on these pages). */
function contentsOf(html: string, tag: string): string[] {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "g"))].map((match) => match[1] ?? "");
}

/** No label inside a heading or a link, so a card's or page's name stays the record's own. */
function expectNoLabelInHeadingsOrLinks(html: string): void {
  for (const tag of ["h1", "h2", "h3", "h4", "a"]) {
    for (const content of contentsOf(html, tag)) expect(content, `a <${tag}>`).not.toContain(LABEL);
  }
}

/** The card (`<article>`) that shows `name`. */
function cardOf(html: string, name: string): string {
  const card = contentsOf(html, "article").find((content) => content.includes(name));
  expect(card, `the card of ${name}`).toBeDefined();
  return card ?? "";
}

/** Education and a certification, which the seed invents for sample profiles. */
const STUDIES = {
  education: [{ school: "National Institute of Design", degree: "BDes", from: 2014, to: 2018 }],
  certifications: [{ name: "Accessibility specialist", issuer: null, year: 2022 }],
};

/** A freelancer with a listed profile, active today; samples get a username without the factory's technical prefix. */
async function freelancer(name: string, options: { sample?: boolean; studies?: boolean } = {}): Promise<UserDocument> {
  const isDemo = options.sample ?? false;
  const username = name.toLowerCase().replace(/\s+/g, "-");
  const user = await createFreelancerUser({ isDemo, fullName: name, username, lastActiveAt: new Date() });
  await createFreelancerProfile({ user: user._id, isDemo, ...(options.studies ? STUDIES : {}) });
  return user;
}

describe("the site notice", () => {
  async function bannerHtml(): Promise<string> {
    const element = await DemoEnvironmentBanner();
    return element ? (await renderHtml(element)).html : "";
  }

  it("says most profiles and jobs are samples while samples lead, and links to the explanation on /about", async () => {
    await createJob({ isDemo: true });
    await discloseSamples();
    const html = await bannerHtml();
    expect(textOf(html)).toContain(`${SAMPLE_SITE_NOTICE.most} Learn more`);
    expect(html).toContain('href="/about#sample-content"');
    expect(textOf(html)).not.toMatch(TECHNICAL_WORDS);
  });

  it("says some once genuine listings lead, and nothing while the disclosures are off", async () => {
    await createJob({ isDemo: true });
    await createJob();
    await createJob();
    await discloseSamples();
    expect(textOf(await bannerHtml())).toContain(SAMPLE_SITE_NOTICE.some);

    await createPlatformSettings({ features: { demoMode: false } });
    expect(await bannerHtml()).toBe("");
  });
});

describe("job cards and the job page", () => {
  it("label each sample job next to its title, never inside it, and describe the listing while samples are on show", async () => {
    // The genuine job is older, so only the genuine-first ranking the description promises puts it first under "Newest".
    await createJob({ title: "Booking dashboard for a clinic", publishedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) });
    await createJob({ isDemo: true, title: "Landing page for a bakery" });
    await discloseSamples();
    await signedIn({ role: "FREELANCER" });
    onPage("/jobs");
    const { html, text } = await renderHtml(await JobsPage(noParams));

    expect(text).toContain("Sample listings are marked “Sample” and can't receive proposals. Real jobs come first, whichever way you sort.");
    expect(html.indexOf("Booking dashboard for a clinic")).toBeLessThan(html.indexOf("Landing page for a bakery"));
    expect(labelsIn(cardOf(html, "Landing page for a bakery"))).toBe(1);
    expect(labelsIn(cardOf(html, "Booking dashboard for a clinic"))).toBe(0);
    expectNoLabelInHeadingsOrLinks(html);
  });

  it("keep each label while the disclosures are off, without the sample wording", async () => {
    await createJob({ isDemo: true, title: "Landing page for a bakery" });
    await samplesWithoutDisclosure();
    await signedIn({ role: "FREELANCER" });
    onPage("/jobs");
    const { html, text } = await renderHtml(await JobsPage(noParams));

    expect(labelsIn(cardOf(html, "Landing page for a bakery"))).toBe(1);
    expect(text).toContain("Open jobs from clients on FORGE.");
    expect(text).not.toContain("Sample listings are marked");
    expect(text).not.toContain("Real jobs come first");
  });

  it("label a sample job and its client, leave out the client's join date and give every real member a note instead of an action", async () => {
    const job = await createJob({ isDemo: true });
    await discloseSamples();
    for (const role of ["FREELANCER", "CLIENT"] as const) {
      await signedIn({ role });
      onPage(`/jobs/${job.slug}`);
      const { html, text } = await renderHtml(await JobPage({ params: Promise.resolve({ slug: job.slug }), searchParams: Promise.resolve({}) }));

      expect(text, role).toContain(SAMPLE_LISTING);
      expect(text, role).toContain(SAMPLE_CLIENT);
      expect(text, role).not.toContain("Member since");
      expect(text, role).toContain(SAMPLE_JOB_NOTE);
      expect(text, role).not.toContain("Apply now");
      expect(text, role).not.toMatch(TECHNICAL_WORDS);
      expectNoLabelInHeadingsOrLinks(html);
    }
  });

  it("show a genuine job and its client as they are", async () => {
    const job = await createJob();
    await discloseSamples();
    await signedIn({ role: "FREELANCER" });
    onPage(`/jobs/${job.slug}`);
    const { html, text } = await renderHtml(await JobPage({ params: Promise.resolve({ slug: job.slug }), searchParams: Promise.resolve({}) }));

    expect(labelsIn(html)).toBe(0);
    expect(text).toContain("Member since");
    expect(text).toContain("Apply now");
  });

  it("show the lists of a sample job's description as bullets, and run them on in its card's excerpt", async () => {
    const description =
      "We sign a few contracts a month and want them reviewed.\n\nWhat you'll work on:\n- Review incoming contracts\n- Mark up risky clauses";
    const job = await createJob({ isDemo: true, title: "Mark up risky clauses in our contracts", description });
    await discloseSamples();
    await signedIn({ role: "FREELANCER" });

    onPage("/jobs");
    const card = cardOf((await renderHtml(await JobsPage(noParams))).html, job.title);
    expect(textOf(card)).toContain("What you'll work on: Review incoming contracts; Mark up risky clauses");

    onPage(`/jobs/${job.slug}`);
    const { html, text } = await renderHtml(await JobPage({ params: Promise.resolve({ slug: job.slug }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("<li class=\"whitespace-pre-wrap\">Review incoming contracts</li>");
    expect(text).not.toContain("- Review incoming contracts");
  });

  it("explain on the apply page that a sample listing takes no proposals", async () => {
    const job = await createJob({ isDemo: true, budgetType: "HOURLY", budgetMin: 185_000, budgetMax: 260_000 });
    await discloseSamples();
    await signedIn({ role: "FREELANCER" });
    onPage(`/jobs/${job.slug}/apply`);
    const { html, text } = await renderHtml(await ApplyPage({ params: Promise.resolve({ slug: job.slug }), searchParams: Promise.resolve({}) }));

    expect(text).toContain("This job can't receive proposals");
    expect(text).not.toContain("Send a proposal");
    expect(text).toContain(SAMPLE_JOB_NOTE);
    expect(text).toContain("Back to jobs");
    expect(text).toContain(SAMPLE_CLIENT);
    // No allowance for a proposal that can't be sent, and "/hr" already says the job is hourly.
    expect(text).not.toContain("Proposals this month");
    expect(text).not.toContain("(hourly)");
    expect(text).not.toMatch(TECHNICAL_WORDS);
    expectNoLabelInHeadingsOrLinks(html);
  });

  it("say in Find work that no real job matches yet, and point to Most recent, while samples are listed", async () => {
    // Best matches leave samples out (§17), so this sample job asking for the freelancer's skill never shows there.
    const skill = await createSkill();
    await createJob({ isDemo: true, category: skill.category, skills: [skill._id] });
    const user = await signedIn({ role: "FREELANCER" });
    await createFreelancerProfile({ user: toObjectId(user.userId), skills: [skill._id] });
    onPage("/dashboard/jobs");

    await samplesWithoutDisclosure();
    const hidden = (await renderHtml(await FindWorkPage(noParams))).text;
    expect(hidden).toContain("No matching jobs right now");
    expect(hidden).not.toContain(SAMPLE_NO_MATCHES.title);

    await discloseSamples();
    const { text } = await renderHtml(await FindWorkPage(noParams));
    expect(text).toContain(SAMPLE_NO_MATCHES.title);
    expect(text).toContain(SAMPLE_NO_MATCHES.body);
    expect(text).toContain("See the most recent jobs");
    expect(text).not.toContain("No matching jobs right now");
    expect(text).not.toMatch(TECHNICAL_WORDS);
  });
});

describe("freelancer cards and the profile page", () => {
  it("label each sample profile next to the name, never inside it, and describe the directory while samples are on show", async () => {
    // The sample is created first, so it would win the `_id` tie-break of "Best match" without the genuine-first ranking.
    await freelancer("Kavya Menon", { sample: true });
    await freelancer("Rohan Kulkarni");
    await discloseSamples();
    await signedIn({ role: "CLIENT" });
    onPage("/freelancers");
    const { html, text } = await renderHtml(await FreelancersPage(noParams));

    expect(text).toContain("Sample profiles are marked “Sample” and can't be messaged or hired. Real profiles come first, whichever way you sort.");
    expect(html.indexOf("Rohan Kulkarni")).toBeLessThan(html.indexOf("Kavya Menon"));
    expect(labelsIn(cardOf(html, "Kavya Menon"))).toBe(1);
    expect(labelsIn(cardOf(html, "Rohan Kulkarni"))).toBe(0);
    expectNoLabelInHeadingsOrLinks(html);

    await createPlatformSettings({ features: { demoMode: false } });
    clearCache();
    const hidden = (await renderHtml(await FreelancersPage(noParams))).text;
    expect(hidden).toContain("Members offering their skills on FORGE.");
    expect(hidden).not.toContain("Real profiles come first");
  });

  it("label a sample profile and its reviews, and leave out when the person joined, was last active and studied", async () => {
    const sample = await freelancer("Kavya Menon", { sample: true, studies: true });
    const contract = await createContract({ freelancer: sample._id, status: "COMPLETED", isDemo: true });
    await createReview({ contract: contract._id, isDemo: true, comment: "Thoughtful work and quick replies." });
    await discloseSamples();
    await signedIn({ role: "CLIENT" });
    onPage("/freelancers/kavya-menon");
    const { html, text } = await renderHtml(
      await FreelancerProfilePage({ params: Promise.resolve({ username: "kavya-menon" }), searchParams: Promise.resolve({}) }),
    );

    expect(text).toContain(SAMPLE_PROFILE);
    expect(text).toContain(SAMPLE_PROFILE_NOTE);
    // Reviews stay, with their label: they show how FORGE works.
    expect(text).toContain("Thoughtful work and quick replies.");
    expect(text).toContain(SAMPLE_REVIEW);
    expect(text).not.toContain("Member since");
    expect(text).not.toMatch(/\bActive (today|this week|this month|more than a month ago)\b/);
    expect(text).not.toContain("Education and certifications");
    expect(text).not.toContain("National Institute of Design");
    expect(text).not.toMatch(/verified/i);
    expect(text).not.toMatch(TECHNICAL_WORDS);
    expectNoLabelInHeadingsOrLinks(html);
  });

  it("show a genuine profile with its join date, activity and education", async () => {
    // Seen by its owner: the contact buttons other members get are async server components, which renderToString can't run.
    const owner = await signedIn({ role: "FREELANCER", fullName: "Rohan Kulkarni" });
    const user = toObjectId(owner.userId);
    await UserModel.updateOne({ _id: user }, { $set: { lastActiveAt: new Date() } });
    await createFreelancerProfile({ user, ...STUDIES });
    await discloseSamples();
    const username = owner.username ?? "";
    onPage(`/freelancers/${username}`);
    const { html, text } = await renderHtml(
      await FreelancerProfilePage({ params: Promise.resolve({ username }), searchParams: Promise.resolve({}) }),
    );

    expect(labelsIn(html)).toBe(0);
    expect(text).toContain("Member since");
    expect(text).toContain("Active today");
    expect(text).toContain("National Institute of Design");
  });

  it("never promise reviews to a sample profile without any", async () => {
    await freelancer("Kavya Menon", { sample: true });
    await discloseSamples();
    await signedIn({ role: "CLIENT" });
    onPage("/freelancers/kavya-menon");
    const { text } = await renderHtml(
      await FreelancerProfilePage({ params: Promise.resolve({ username: "kavya-menon" }), searchParams: Promise.resolve({}) }),
    );

    expect(text).toContain(SAMPLE_PROFILE_NO_REVIEWS);
    expect(text).not.toContain("Reviews appear here after clients complete contracts");
    expect(text).toContain("Copy link");
  });
});

describe("page descriptions", () => {
  it("say on the home page that samples are marked, and speak of real accounts in the email point, only while samples are on show", async () => {
    await createJob({ isDemo: true });
    await createPlatformSettings({ features: { demoMode: true } });
    onPage("/");
    const before = (await renderHtml(await HomePage())).text;
    expect(before).toContain("A preview of what members see.");
    expect(before).toContain("Accounts confirm their email address before they pay for a membership");
    expect(before).not.toContain("Real accounts confirm");

    await createDemoMetadata({ status: "COMPLETE" });
    clearCache();
    const shown = (await renderHtml(await HomePage())).text;
    expect(shown).toContain("Sample jobs and profiles are marked “Sample”.");
    expect(shown).toContain("Real accounts confirm their email address before they pay for a membership");
    expect(shown).not.toContain("A preview of what members see.");
  });

  it("say on /explore that its counts include samples and genuine jobs come first, only while samples are on show", async () => {
    await createJob({ isDemo: true });
    await createPlatformSettings({ features: { demoMode: true } });
    await signedIn({ role: "FREELANCER" });
    onPage("/explore");
    const before = (await renderHtml(await ExplorePage())).text;
    expect(before).not.toContain("samples included");
    expect(before).toContain("Skills asked for most in open jobs published in the last 30 days.");
    expect(before).toContain("The most recently published open jobs.");

    await createDemoMetadata({ status: "COMPLETE" });
    clearCache();
    const shown = (await renderHtml(await ExplorePage())).text;
    expect(shown).toContain("Open listings in each category right now, samples included.");
    // Trending skills and the latest jobs rank genuine demand before samples, so neither claims a plain order by count or date.
    expect(shown).toContain("Skills asked for in listings published in the last 30 days, samples included. Skills real jobs ask for come first.");
    expect(shown).toContain("A selection of freelancers from the directory. Samples are marked “Sample”.");
    expect(shown).toContain("The newest open jobs, real jobs first. Samples are marked “Sample”.");
    expect(shown).not.toContain("The most recently published open jobs.");
  });
});

describe("the note before every purchase", () => {
  const most = sampleMarketplaceNotice("most");

  it("says what samples are before any price, wherever a member can buy a membership", async () => {
    await createJob({ isDemo: true });
    await discloseSamples();
    expect(most.body).toMatch(/can't apply to, hire, message, invite or pay them/);
    expect(most.body).toContain("A membership is for working with real members");

    await signedIn({ role: "FREELANCER", membership: "none" });
    onPage("/membership");
    const page = await renderHtml(await withCheckoutRendered(await MembershipPage(noParams)));
    expect(page.text).toContain(most.title);
    expect(page.text).toContain(most.body);
    // Before the plans' pay buttons ("Pay ₹99 with Razorpay").
    const firstPayButton = page.text.search(/Pay ₹[\d,.]+ with Razorpay/);
    expect(firstPayButton).toBeGreaterThan(0);
    expect(page.text.indexOf(most.body)).toBeLessThan(firstPayButton);

    onPage(PATHS.freelancer.subscription);
    const viewer = await requireViewer({ membership: "exempt" });
    const billing = await renderHtml(await MembershipBilling({ viewer, billingPath: toRoute(PATHS.freelancer.subscription) }));
    expect(billing.text).toContain(most.body);

    await signedIn({ role: "CLIENT", membership: "none", onboardingCompleted: false });
    onPage("/onboarding");
    const client = await requireViewer({ allowIncompleteOnboarding: true, membership: "exempt" });
    // The props the wizard passes on step 9 (src/app/onboarding/page.tsx).
    const step = MembershipStep({
      role: "CLIENT",
      email: client.email,
      emailVerified: client.emailVerified,
      membership: client.membership,
      data: await getMembershipStepData(),
      readOnly: false,
      backHref: toRoute(onboardingStepPath(8)),
    });
    const wizard = await renderHtml(await withCheckoutRendered(step));
    // Once: the step shows the checkout's note, not a second one of its own.
    expect(wizard.text.split(most.body)).toHaveLength(2);
  });

  it("is left out while the disclosures are off", async () => {
    await createJob({ isDemo: true });
    await samplesWithoutDisclosure();
    await signedIn({ role: "CLIENT", membership: "none" });
    onPage(PATHS.client.payments);
    const viewer = await requireViewer({ membership: "exempt" });
    const { text } = await renderHtml(await MembershipBilling({ viewer, billingPath: toRoute(PATHS.client.payments) }));
    expect(text).toContain("Membership plans");
    expect(text).not.toContain(most.body);
    expect(text).not.toContain(sampleMarketplaceNotice("some").body);
  });
});
