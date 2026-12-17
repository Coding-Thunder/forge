import { createElement, type ComponentProps, type ReactElement } from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminJobsPage from "@/app/admin/jobs/page";
import AdminReportsPage from "@/app/admin/reports/page";
import AdminUserPage from "@/app/admin/users/[id]/page";
import { toClientViewer } from "@/components/layout/client-viewer";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { requireRole } from "@/server/auth/viewer";
import { createClientUser, createFreelancerProfile, createJob, createPortfolioProject, createReport, createReview } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";

/**
 * Staff moderation of seeded records on the admin pages (§17), rendered to
 * HTML for a signed-in super admin: sample jobs, reviews and portfolio projects
 * offer the same moderation as genuine ones, a sample account offers only
 * suspend and ban, and sample reports still can't be handled.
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
    usePathname: () => "/admin",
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
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** The page as HTML, rendered the way the admin shell hosts it (a static prerender also renders its async sections). */
async function render(path: string, page: Promise<ReactElement>): Promise<{ html: string; text: string }> {
  setRequestHeaders({ "x-forge-pathname": path, "x-forge-search": "" });
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const { prelude } = await prerenderToNodeStream(
    createElement(
      AppRouterContext.Provider,
      { value: ROUTER },
      createElement(
        TooltipProvider,
        null,
        createElement(ViewerProvider, { viewer: toClientViewer(viewer) } as ComponentProps<typeof ViewerProvider>, await page),
      ),
    ),
  );
  let html = "";
  for await (const chunk of prelude) html += String(chunk);
  return { html, text: textOf(html) };
}

function userPage(id: string) {
  return render(`/admin/users/${id}`, AdminUserPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }));
}

const SAMPLE_NOTE = "This is a sample account. You can suspend or ban it to hide it and its listings; other changes are turned off.";

beforeEach(async () => {
  const owner = await createPasswordUser({ role: "SUPER_ADMIN" });
  await signIn(owner.email);
});

describe("admin user page", () => {
  it("offers only suspend and ban on a sample account, and moderation of its projects and reviews", async () => {
    const review = await createReview({ isDemo: true, comment: "Sample review text about the delivery." });
    const freelancerId = review.reviewee.toHexString();
    await createFreelancerProfile({ user: review.reviewee, isDemo: true });
    await createPortfolioProject({ freelancer: review.reviewee, isDemo: true, title: "Sample bakery booking site" });

    const { text } = await userPage(freelancerId);

    expect(text).toContain("Sample account");
    expect(text).toContain(SAMPLE_NOTE);
    expect(text).toContain("Suspend");
    expect(text).toContain("Ban");
    expect(text).toContain("No email is sent.");
    for (const control of ["Sign out everywhere", "Change role", "Grant complimentary months", "Start support view"]) {
      expect(text).not.toContain(control);
    }
    expect(text).toContain("Sample data");
    expect(text).toContain("Portfolio");
    expect(text).toContain("Sample bakery booking site");
    expect(text).toContain("Remove");
    expect(text).toContain("Reviews received");
    expect(text).toContain("Sample review text about the delivery.");
    expect(text).toContain("Remove review");
    expect(text).not.toMatch(/demo account|labelled demo data/i);
  });

  it("keeps every control on a genuine member's page, without the sample note", async () => {
    const member = await createClientUser({ fullName: "Kavya Menon" });
    const { text } = await userPage(member._id.toHexString());
    expect(text).not.toContain(SAMPLE_NOTE);
    for (const control of ["Suspend", "Sign out everywhere", "Change role", "Grant complimentary months", "Start support view"]) {
      expect(text).toContain(control);
    }
    expect(text).toContain("Both sign them out everywhere, and they get a notification with the reason.");
    expect(text).toContain("Reviews received");
    expect(text).not.toContain("Portfolio");
  });
});

describe("admin jobs and reports", () => {
  it("lists sample jobs with the same moderation actions as genuine ones", async () => {
    await createJob({ isDemo: true, title: "Sample booking dashboard job" });
    const { html, text } = await render("/admin/jobs", AdminJobsPage({ params: Promise.resolve({}), searchParams: Promise.resolve({ data: "demo" }) }));
    expect(text).toContain("Sample booking dashboard job");
    expect(text).toContain("Flag");
    expect(text).toContain("Remove");
    expect(html).toMatch(/href="\/jobs\/sample-booking-dashboard-job[^"]*"/);
  });

  it("moderates a sample job a genuine member reported, while sample reports stay read-only", async () => {
    const sampleJob = await createJob({ isDemo: true, title: "Sample job someone reported" });
    await createReport({ targetType: "JOB", targetId: sampleJob._id.toHexString() });
    await createReport({ isDemo: true, details: "A sample report about a sample job." });

    const { text } = await render("/admin/reports", AdminReportsPage({ params: Promise.resolve({}), searchParams: Promise.resolve({ data: "all" }) }));
    expect(text).toContain("Sample job someone reported");
    expect(text).toContain("A sample report about a sample job.");
    expect(text.match(/View job/g)).toHaveLength(2);
    expect(text.match(/Remove/g)).toHaveLength(2);
    // Both sample jobs can be moderated, but only the genuine report can be handled.
    expect(text.match(/Mark actioned/g)).toHaveLength(1);
    expect(text.match(/Dismiss/g)).toHaveLength(1);
  });
});
