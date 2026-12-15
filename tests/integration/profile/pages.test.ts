import { createElement, type ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { describe, expect, it, vi } from "vitest";
import FreelancerProfilePage from "@/app/dashboard/profile/page";
import { toClientViewer } from "@/components/layout/client-viewer";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { requireRole } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { createFreelancerProfile, createPlatformSettings } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { signedIn } from "./helpers";

/**
 * /dashboard/profile rendered to HTML for the signed-in freelancer, the way
 * the app shell hosts it: what it says about who can open the profile while
 * the freelancer has no membership, and that a sample account (whose profile
 * can't be changed, §17) gets no checklist of things to add.
 */

// The shared next/navigation mock plus the client hooks the page's client components call.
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
    usePathname: () => "/dashboard/profile",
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

async function renderProfilePage(): Promise<{ html: string; text: string }> {
  const viewer = await requireRole("FREELANCER", { membership: "exempt" });
  const element = await FreelancerProfilePage();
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

/** The signed-in freelancer's profile set to `visibility`. */
async function setVisibility(userId: string, visibility: "PUBLIC" | "PRIVATE"): Promise<void> {
  const user = toObjectId(userId);
  if (await FreelancerProfileModel.exists({ user })) await FreelancerProfileModel.updateOne({ user }, { $set: { visibility } });
  else await createFreelancerProfile({ user, visibility });
}

const PUBLIC_NOTE = "Members with a direct link to it can still open it.";
const PRIVATE_NOTE = "It is also set to private, so members can't open it, even with a direct link.";

describe("freelancer profile page", () => {
  it("tells a freelancer without a membership that members can still open a public profile by link", async () => {
    const user = await signedIn({ role: "FREELANCER", membership: "none" });
    await setVisibility(user.userId, "PUBLIC");
    const { html, text } = await renderProfilePage();
    expect(text).toContain("Your profile isn't listed in the freelancer directory");
    expect(text).toContain(PUBLIC_NOTE);
    expect(text).not.toContain(PRIVATE_NOTE);
    // A profile its owner can change keeps its checklist (the contrast for the sample account below).
    expect(html).toContain('aria-label="Profile completion"');
    expect(text).toContain("Add a profile photo");
  });

  // A private profile is a 404 for everyone but its owner and FORGE admins (profile/public.ts).
  it("does not promise members a private profile by link", async () => {
    const user = await signedIn({ role: "FREELANCER", membership: "none" });
    await setVisibility(user.userId, "PRIVATE");
    const { text } = await renderProfilePage();
    expect(text).toContain("Your profile isn't listed in the freelancer directory");
    expect(text).toContain(PRIVATE_NOTE);
    expect(text).not.toContain(PUBLIC_NOTE);
  });

  it("shows a sample account no profile checklist", async () => {
    await createPlatformSettings({ features: { showcaseLogins: true } });
    const user = await signedIn({ role: "FREELANCER", isDemo: true, isShowcase: true });
    await setVisibility(user.userId, "PUBLIC");
    const { html, text } = await renderProfilePage();
    expect(text).toContain("This is a sample account in FORGE's simulated marketplace, so its profile can't be changed.");
    expect(html).not.toContain('aria-label="Profile completion"');
    expect(text).not.toContain("Add a profile photo");
  });
});
