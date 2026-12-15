import { createElement, type ComponentProps, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import type { Types } from "mongoose";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { describe, expect, it, vi } from "vitest";
import ClientJobPage from "@/app/client/jobs/[id]/page";
import ClientJobsPage from "@/app/client/jobs/page";
import { toClientViewer } from "@/components/layout/client-viewer";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { requireRole } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import type { JobAttrs } from "@/server/models/job";
import { createJob, createPlatformSettings } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { createPasswordUser, signIn } from "../auth/helpers";

/**
 * The client's job page and job list rendered to HTML for a signed-in client,
 * the way the app shell hosts them: a job that takes no invitations or
 * proposals says what the client can still do, and never offers what the job
 * or the account can't do (§17: a sample account can't publish; a filled job
 * can't be reopened; a job FORGE removed can be neither published nor reopened).
 */

// The shared next/navigation mock plus the client hooks the pages' client components call.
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
    usePathname: () => "/client/jobs",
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

async function render(element: ReactElement): Promise<{ html: string; text: string }> {
  const viewer = await requireRole("CLIENT");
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

/** A signed-in client: a real member, or a sample account (showcase logins on). */
async function signedInClient(sample = false): Promise<Types.ObjectId> {
  if (sample) await createPlatformSettings({ features: { showcaseLogins: true } });
  const user = await createPasswordUser({ role: "CLIENT", fullName: "Asha Rao", ...(sample ? { isDemo: true, isShowcase: true } : {}) });
  await signIn(user.email);
  return toObjectId(user.userId);
}

async function jobPage(jobId: Types.ObjectId, tab: "applicants" | "invite") {
  return render(await ClientJobPage({ params: Promise.resolve({ id: jobId.toHexString() }), searchParams: Promise.resolve({ tab }) }));
}

const CLOSED_TO_INVITES = "Invitations can only be sent while the job is open.";
const REMOVED = { status: "REMOVED", reason: "It asked for payment outside FORGE." } as const;

describe("client job page", () => {
  it.each<[string, Partial<JobAttrs>, string]>([
    ["filled", { status: "FILLED", hiredCount: 1, freelancersNeeded: 1, closedAt: new Date() }, `${CLOSED_TO_INVITES} Every position on this job is filled.`],
    ["paused", { status: "PAUSED" }, `${CLOSED_TO_INVITES} Reopen it to invite freelancers.`],
    ["closed", { status: "CLOSED", closedAt: new Date() }, `${CLOSED_TO_INVITES} Reopen it to invite freelancers.`],
    ["draft", { status: "DRAFT", publishedAt: null }, `${CLOSED_TO_INVITES} Publish it to invite freelancers.`],
    ["open but removed by FORGE", { status: "OPEN", moderation: REMOVED }, "FORGE removed this job, so you can't invite freelancers to it."],
  ])("says on the invite tab of a real client's %s job what is possible", async (_state, attrs, hint) => {
    const client = await signedInClient();
    const job = await createJob({ client, ...attrs });
    const { text } = await jobPage(job._id, "invite");
    expect(text).toContain(hint);
    expect(text).not.toMatch(/publish or reopen/i);
  });

  it.each<[string, Partial<JobAttrs>, string]>([
    ["draft", { status: "DRAFT", publishedAt: null }, "Sample accounts can save drafts but can't publish them."],
    ["closed", { status: "CLOSED", closedAt: new Date() }, "Reopen it to invite freelancers."],
  ])("never tells a sample account to publish its %s job", async (_state, attrs, hint) => {
    const client = await signedInClient(true);
    const job = await createJob({ client, isDemo: true, ...attrs });
    const invite = await jobPage(job._id, "invite");
    expect(invite.text).toContain(`${CLOSED_TO_INVITES} ${hint}`);
    const applicants = await jobPage(job._id, "applicants");
    expect(applicants.text).toContain("No proposals yet");
    expect(applicants.text).toContain(attrs.status === "DRAFT" ? hint : "Reopen the job so freelancers can apply.");
    for (const { text } of [invite, applicants]) expect(text).not.toMatch(/publish (?:it|the job)/i);
  });

  it("offers no invitations on the applicants tab of a job FORGE removed", async () => {
    const client = await signedInClient();
    const job = await createJob({ client, status: "OPEN", moderation: REMOVED });
    const { html, text } = await jobPage(job._id, "applicants");
    expect(text).toContain("FORGE removed this job, so freelancers can't apply to it.");
    expect(text).not.toContain("Proposals appear here as freelancers apply.");
    // Only the tab links to the invite tab; the empty state has no "Invite freelancers" button.
    expect(html.split(`href="/client/jobs/${job._id.toHexString()}?tab=invite"`)).toHaveLength(2);
  });
});

describe("client job list", () => {
  it("points a sample account with no open job at reopening one, not at posting one", async () => {
    const client = await signedInClient(true);
    await createJob({ client, isDemo: true, status: "PAUSED" });
    const { text } = await render(await ClientJobsPage({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
    expect(text).toContain("No open jobs");
    expect(text).toContain("Reopen a paused or closed job to receive proposals. Sample accounts can save drafts but can't publish them.");
    expect(text).not.toContain("Post a job to start receiving proposals");
  });

  it("asks a real client with no open job to post one", async () => {
    await signedInClient();
    const { text } = await render(await ClientJobsPage({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
    expect(text).toContain("Post a job to start receiving proposals from freelancers.");
  });
});
