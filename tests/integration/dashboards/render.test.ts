import { createElement, type ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { describe, expect, it, vi } from "vitest";
import ClientDashboardPage from "@/app/client/dashboard/page";
import FreelancerDashboardPage from "@/app/dashboard/page";
import { toClientViewer } from "@/components/layout/client-viewer";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { SAMPLE_ACCOUNT_MEMBERSHIP, SAMPLE_AMOUNTS_NOTE, SAMPLE_NO_MATCHES } from "@/components/marketplace/sample-copy";
import { TooltipProvider } from "@/components/ui/tooltip";
import { startSupportViewAction } from "@/server/actions/support-view";
import { requireRole } from "@/server/auth/viewer";
import { clearCache } from "@/server/cache";
import { toObjectId } from "@/server/db/dto";
import {
  createClientUser,
  createContract,
  createDemoMetadata,
  createFreelancerUser,
  createJob,
  createMilestone,
  createPlatformSettings,
  createProposal,
  createTransaction,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, requestFrom, signIn } from "../auth/helpers";

/**
 * Both dashboards rendered to HTML the way the app shell hosts them (router,
 * tooltip and viewer providers): new accounts get empty states that name the
 * next step, figures link to their detail pages, a sample account's money is
 * labelled "Sample", and a support view offers nothing that changes data.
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

const PAGES = {
  FREELANCER: { path: "/dashboard", render: FreelancerDashboardPage },
  CLIENT: { path: "/client/dashboard", render: ClientDashboardPage },
} as const;

type DashboardRole = keyof typeof PAGES;

function textOf(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** The signed-in account's dashboard as HTML and as plain text. */
async function renderDashboard(role: DashboardRole): Promise<{ html: string; text: string }> {
  const page = PAGES[role];
  setRequestHeaders({ "x-forge-pathname": page.path, "x-forge-search": "" });
  const viewer = await requireRole(role);
  const element = await page.render();
  const html = renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: ROUTER },
      createElement(
        TooltipProvider,
        null,
        // The page goes in as the provider's children (the third argument).
        createElement(ViewerProvider, { viewer: toClientViewer(viewer) } as ComponentProps<typeof ViewerProvider>, element),
      ),
    ),
  );
  return { html, text: textOf(html) };
}

async function signedInAs(options: Parameters<typeof createPasswordUser>[0]) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

describe("freelancer dashboard page", () => {
  it("shows a new freelancer what to do first", async () => {
    await signedInAs({ role: "FREELANCER", fullName: "Meera Iyer" });

    const { html, text } = await renderDashboard("FREELANCER");

    expect(text).toMatch(/Good (morning|afternoon|evening), Meera/);
    expect(text).toContain("Complete your profile");
    expect(text).toContain("No proposals in the last 8 weeks");
    expect(text).toContain("Send your first proposal.");
    expect(text).toContain("No matching jobs right now");
    expect(text).toContain("You have no notifications yet");
    expect(text).toContain("Paid through FORGE");
    expect(text).toContain("Recorded outside FORGE");
    expect(text).toContain("Proposals sent this month");
    expect(text).not.toContain(SAMPLE_AMOUNTS_NOTE);
    for (const href of ["/dashboard/jobs", "/dashboard/applications", "/dashboard/saved-jobs", "/dashboard/earnings", "/dashboard/notifications"]) {
      expect(html).toContain(`href="${href}"`);
    }
  });

  it("says no real job matches yet, and leads Find work to Most recent, while samples are listed", async () => {
    await signedInAs({ role: "FREELANCER", fullName: "Meera Iyer" });
    // Recommendations come from the viewer's own realm only (§17), so a listed sample job never fills them.
    await createJob({ isDemo: true });
    await createPlatformSettings({ features: { demoMode: true } });
    await createDemoMetadata({ status: "COMPLETE" });
    clearCache();

    const { html, text } = await renderDashboard("FREELANCER");

    expect(text).toContain(SAMPLE_NO_MATCHES.title);
    expect(text).toContain(SAMPLE_NO_MATCHES.body);
    expect(text).not.toContain("No matching jobs right now");
    expect(html).toContain('href="/dashboard/jobs?tab=recent"');
  });

  it("charts this week's proposals and lists them in the activity feed", async () => {
    const user = await signedInAs({ role: "FREELANCER", fullName: "Meera Iyer" });
    const client = await createClientUser({ fullName: "Kabir Menon" });
    const job = await createJob({ client: client._id, title: "Brand guidelines" });
    await createProposal({ job: job._id, freelancer: toObjectId(user.userId) });

    const { html, text } = await renderDashboard("FREELANCER");

    expect(text).toContain("1 proposal sent in the last 8 weeks, 1 this week.");
    expect(text).toContain("Show the numbers as a table");
    expect(html).toContain('role="img"');
    expect(text).toContain("You sent a proposal");
    expect(text).toContain("Brand guidelines");
    expect(html).toContain('href="/dashboard/applications?status=SUBMITTED"');
    expect(text).not.toContain("No proposals in the last 8 weeks");
  });

  it("labels a sample account's money as samples", async () => {
    await createPlatformSettings({ features: { showcaseLogins: true } });
    const user = await signedInAs({ role: "FREELANCER", fullName: "Asha Rao", isDemo: true, isShowcase: true });
    const freelancer = toObjectId(user.userId);
    const client = await createClientUser({ isDemo: true });
    const contract = await createContract({ client: client._id, freelancer, paymentMode: "RAZORPAY", isDemo: true });
    const milestone = await createMilestone({
      contract: contract._id,
      amount: 80_000,
      status: "APPROVED",
      payment: { status: "PAID_ON_PLATFORM", recordedAt: new Date() },
      isDemo: true,
    });
    await createTransaction({
      user: client._id,
      counterparty: freelancer,
      kind: "MILESTONE_PAYMENT",
      amount: 80_000,
      refs: { contract: contract._id, milestone: milestone._id },
      isDemo: true,
    });

    const { text } = await renderDashboard("FREELANCER");

    expect(text).toContain(SAMPLE_AMOUNTS_NOTE);
    expect(text).toContain(SAMPLE_ACCOUNT_MEMBERSHIP.detail);
    expect(text).not.toMatch(/verified|simulated/i);
    // A sample account's profile can't be changed (§17): no checklist card and no "Complete your profile" action.
    expect(text).not.toContain("Complete your profile");
    expect(text).not.toContain("Add a profile photo");
    expect(text).toContain("View your profile");
  });
});

describe("client dashboard page", () => {
  it("shows a new client what to do first", async () => {
    await signedInAs({ role: "CLIENT", fullName: "Meera Iyer" });

    const { html, text } = await renderDashboard("CLIENT");

    expect(text).toMatch(/Good (morning|afternoon|evening), Meera/);
    expect(text).toContain("Nothing is waiting for you");
    expect(text).toContain("Post a job to start receiving proposals.");
    expect(text).toContain("No proposals in the last 8 weeks");
    expect(text).toContain("You have no notifications yet");
    expect(text).toContain("Paid through FORGE");
    expect(text).toContain("Recorded as paid outside FORGE");
    expect(text).not.toContain(SAMPLE_AMOUNTS_NOTE);
    for (const href of ["/client/jobs/create", "/client/jobs", "/client/applications", "/client/payments", "/client/notifications"]) {
      expect(html).toContain(`href="${href}"`);
    }
  });

  it("points to jobs with new proposals", async () => {
    const user = await signedInAs({ role: "CLIENT", fullName: "Meera Iyer" });
    const job = await createJob({ client: toObjectId(user.userId), title: "Data pipeline" });
    const freelancer = await createFreelancerUser({ fullName: "Kabir Menon" });
    await createProposal({ job: job._id, freelancer: freelancer._id });

    const { html, text } = await renderDashboard("CLIENT");

    expect(text).toContain("Data pipeline");
    expect(html).toContain(`href="/client/jobs/${job._id.toHexString()}?tab=applicants&amp;status=SUBMITTED"`);
    expect(text).toContain("1 proposal received in the last 8 weeks, 1 this week.");
    expect(text).toContain("Kabir Menon sent a proposal");
    expect(text).not.toContain("Nothing is waiting for you");
  });

  it("asks a showcase client neither to publish a job nor to complete its profile", async () => {
    await createPlatformSettings({ features: { showcaseLogins: true } });
    const user = await signedInAs({ role: "CLIENT", fullName: "Asha Rao", isDemo: true, isShowcase: true });
    // Like the seeded showcase client: a published job, no proposals in the last 8 weeks and no logo.
    await createJob({ client: toObjectId(user.userId), title: "Data pipeline", isDemo: true });

    const { html, text } = await renderDashboard("CLIENT");

    expect(text).toContain("Sample accounts can save job drafts but can't publish them");
    expect(text).not.toContain("Describe the work and publish it to freelancers");
    expect(text).toContain("No proposals in the last 8 weeks");
    expect(text).toContain("Invite freelancers to an open job, or reopen a paused or closed one.");
    expect(text).not.toMatch(/publish a job/i);
    expect(text).not.toContain("Complete your company profile");
    // The weekly "Proposals received" empty state offers no "Post a job" button.
    const weekly = html.slice(html.indexOf("No proposals in the last 8 weeks"), html.indexOf("Recent activity"));
    expect(weekly.length).toBeGreaterThan(0);
    expect(weekly).not.toContain('href="/client/jobs/create"');
  });

  it("offers nothing that changes data during an admin support view", async () => {
    const target = await createPasswordUser({ role: "CLIENT", fullName: "Saanvi Gupta" });
    const admin = await createPasswordUser({ role: "ADMIN", fullName: "Arjun Pillai" });
    await signIn(admin.email);
    requestFrom("198.51.100.50");
    const started = await startSupportViewAction({ userId: target.userId, reason: "Customer asked about their dashboard." });
    expect(started.ok).toBe(true);

    const { html, text } = await renderDashboard("CLIENT");

    expect(text).toContain("Saanvi Gupta's dashboard");
    expect(text).not.toMatch(/Good (morning|afternoon|evening)/);
    expect(html).not.toContain('href="/client/jobs/create"');
    expect(text).not.toContain("Complete your company profile");
    expect(text).not.toContain("Renew membership");
  });
});
