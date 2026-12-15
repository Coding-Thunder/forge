import { createElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { describe, expect, it, vi } from "vitest";
import ClientContractPage from "@/app/client/contracts/[id]/page";
import NewContractPage from "@/app/client/contracts/new/page";
import ClientContractsPage from "@/app/client/contracts/page";
import FreelancerProjectPage from "@/app/dashboard/projects/[id]/page";
import FreelancerProjectsPage from "@/app/dashboard/projects/page";
import { HireForm, type HireFormProps } from "@/components/contracts/hire-form";
import { toClientViewer } from "@/components/layout/client-viewer";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createContractAction } from "@/server/actions/contracts";
import type { Actor } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { MilestoneModel } from "@/server/models/milestone";
import { UserModel } from "@/server/models/user";
import { SAMPLE_ACCOUNT_REFUSALS } from "@/server/security/demo-guard";
import { acceptOffer, completeContract, createContractFromProposal } from "@/server/services/contracts/service";
import { openDispute } from "@/server/services/disputes/service";
import {
  approveMilestone,
  recordOffPlatformPayment,
  startMilestone,
  submitMilestone,
} from "@/server/services/milestones/service";
import { createClientProfile, createFreelancerProfile, createJob, createPlatformSettings, createProposal } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { expectNotFound } from "../../helpers/next";
import { createPasswordUser, memberActor, signIn } from "../auth/helpers";
import { contractInput, TERMS } from "./helpers";

/**
 * The F5 pages rendered to HTML for a signed-in party, the way the app shell
 * hosts them (router, tooltip and viewer providers): every contract state
 * renders without errors and shows the viewer's next step.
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
    usePathname: () => "/",
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({}),
  };
});

vi.mock("@/server/services/messaging/service", () => ({
  ensureConversation: vi.fn(async () => ({ conversationId: "64b7f0c2a1b2c3d4e5f60799" })),
  postSystemMessage: vi.fn(async () => undefined),
}));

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

interface Account {
  email: string;
  actor: Actor;
  id: string;
}

async function account(role: "CLIENT" | "FREELANCER", fullName: string): Promise<Account> {
  const created = await createPasswordUser({ role, fullName });
  const user = await UserModel.findById(created.userId).orFail();
  if (role === "CLIENT" && !(await ClientProfileModel.exists({ user: user._id }))) await createClientProfile({ user: user._id });
  if (role === "FREELANCER" && !(await FreelancerProfileModel.exists({ user: user._id }))) {
    await createFreelancerProfile({ user: user._id });
  }
  return { email: created.email, actor: await memberActor(user), id: user._id.toHexString() };
}

async function parties(type: "FIXED" | "HOURLY" = "FIXED") {
  const client = await account("CLIENT", "Asha Rao");
  const freelancer = await account("FREELANCER", "Vikram Shah");
  const job = await createJob({
    client: toObjectId(client.actor.id),
    budgetType: type,
    title: "Marketing site rebuild",
    ...(type === "HOURLY" ? { budgetMin: 50_000, budgetMax: 200_000 } : {}),
  });
  const proposal = await createProposal({
    job: job._id,
    freelancer: toObjectId(freelancer.actor.id),
    bidAmount: type === "HOURLY" ? 120_000 : 3_000_000,
    bidType: type,
  });
  return { client, freelancer, job, proposal };
}

async function offer(type: "FIXED" | "HOURLY" = "FIXED") {
  const setup = await parties(type);
  const form =
    type === "HOURLY"
      ? { type: "HOURLY" as const, amount: "1200", milestones: [{ title: "Week 1", amount: "48000", dueDate: "2026-12-22" }] }
      : {};
  const { contractId } = await createContractFromProposal(setup.client.actor, contractInput(setup.proposal._id.toHexString(), form));
  return { ...setup, contractId };
}

function html(element: ReactElement, viewer: Actor): string {
  return renderToString(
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
}

async function contractPage(as: Account, party: "CLIENT" | "FREELANCER", contractId: string): Promise<string> {
  await signIn(as.email);
  const props = { params: Promise.resolve({ id: contractId }), searchParams: Promise.resolve({}) };
  const element = party === "CLIENT" ? await ClientContractPage(props) : await FreelancerProjectPage(props);
  return html(element, as.actor);
}

function text(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** The HireForm element a page returns (found through children; no component is called). */
function findHireForm(node: ReactNode): ReactElement<HireFormProps> | null {
  if (Array.isArray(node)) {
    for (const child of node as ReactNode[]) {
      const found = findHireForm(child);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) return null;
  if (node.type === HireForm) return node as unknown as ReactElement<HireFormProps>;
  return findHireForm(node.props.children);
}

describe("contract pages", () => {
  it("show an offer to both sides with the right answer buttons", async () => {
    await createPlatformSettings({ features: { milestonePaymentsMode: "OFF_PLATFORM" } });
    const { client, freelancer, contractId } = await offer();

    const freelancerView = text(await contractPage(freelancer, "FREELANCER", contractId));
    expect(freelancerView).toContain("Asha Rao sent you a contract offer");
    expect(freelancerView).toContain("Accept offer");
    expect(freelancerView).toContain("Decline");
    expect(freelancerView).toContain("Design and content plan");
    expect(freelancerView).toContain(TERMS);

    const clientView = text(await contractPage(client, "CLIENT", contractId));
    expect(clientView).toContain("Waiting for Vikram Shah to answer your offer");
    expect(clientView).toContain("Withdraw offer");
    expect(clientView).not.toContain("Accept offer");
  });

  it("walk an active contract through submission, approval and an off-platform payment record", async () => {
    await createPlatformSettings({ features: { milestonePaymentsMode: "OFF_PLATFORM" } });
    const { client, freelancer, contractId } = await offer();
    await acceptOffer(freelancer.actor, contractId);
    const contract = await ContractModel.findById(contractId).orFail().lean();
    const milestones = await MilestoneModel.find({ contract: contract._id }).sort({ order: 1 }).lean();
    const first = milestones[0]?._id.toHexString() ?? "";

    expect(text(await contractPage(freelancer, "FREELANCER", contractId))).toContain("Start work");

    await startMilestone(freelancer.actor, first);
    await submitMilestone(freelancer.actor, { milestoneId: first, note: "Wireframes are ready.", links: ["https://example.com/wireframes"], fileIds: [] });
    const review = text(await contractPage(client, "CLIENT", contractId));
    expect(review).toContain("Approve");
    expect(review).toContain("Request changes");
    expect(review).toContain("Wireframes are ready.");
    expect(review).toContain("example.com/wireframes");
    expect(review).toContain("Open a dispute");
    expect(review).toContain("Cancel contract");

    await approveMilestone(client.actor, { milestoneId: first, feedback: "Looks good." });
    const approved = text(await contractPage(client, "CLIENT", contractId));
    expect(approved).toContain("Record payment");
    expect(approved).toContain("Not paid yet");

    await recordOffPlatformPayment(client.actor, { milestoneId: first, reference: "UPI 1234" });
    const recorded = text(await contractPage(freelancer, "FREELANCER", contractId));
    expect(recorded).toContain("Recorded as paid outside FORGE");
    expect(recorded).toContain("Confirm receipt");
    expect(recorded).not.toContain("Paid through FORGE");
  });

  it("show the hourly wording, the dispute panel and the review form", async () => {
    await createPlatformSettings({ features: { milestonePaymentsMode: "OFF_PLATFORM" } });
    const hourly = await offer("HOURLY");
    await acceptOffer(hourly.freelancer.actor, hourly.contractId);
    const hourlyView = text(await contractPage(hourly.client, "CLIENT", hourly.contractId));
    expect(hourlyView).toContain("Billing periods");
    expect(hourlyView).toContain("Hourly contract: the amount is the agreed hourly rate");

    await openDispute(hourly.client.actor, {
      contractId: hourly.contractId,
      milestoneId: null,
      reason: "QUALITY",
      description: "The delivered pages do not match the agreed wireframes at all.",
      evidence: [],
    });
    const disputed = text(await contractPage(hourly.freelancer, "FREELANCER", hourly.contractId));
    expect(disputed).toContain("Dispute");
    expect(disputed).toContain("paused");
    expect(disputed).toContain("Add evidence");
    expect(disputed).not.toContain("Start work");

    const fixed = await offer();
    await acceptOffer(fixed.freelancer.actor, fixed.contractId);
    const planned = await MilestoneModel.find({ contract: fixed.contractId }).sort({ order: 1 }).lean();
    for (const milestone of planned) {
      const id = milestone._id.toHexString();
      await startMilestone(fixed.freelancer.actor, id);
      await submitMilestone(fixed.freelancer.actor, { milestoneId: id, note: "Done.", links: [], fileIds: [] });
      await approveMilestone(fixed.client.actor, { milestoneId: id, feedback: null });
    }
    expect(text(await contractPage(fixed.client, "CLIENT", fixed.contractId))).toContain("Complete contract");
    await completeContract(fixed.client.actor, fixed.contractId);
    const completed = text(await contractPage(fixed.freelancer, "FREELANCER", fixed.contractId));
    expect(completed).toContain("Contract completed");
    expect(completed).toContain("Publish review");
  });

  it("are not found for anyone outside the contract", async () => {
    const { contractId } = await offer();
    const stranger = await account("CLIENT", "Nisha Kapoor");
    await signIn(stranger.email);
    await expectNotFound(ClientContractPage({ params: Promise.resolve({ id: contractId }), searchParams: Promise.resolve({}) }));
    await expectNotFound(ClientContractPage({ params: Promise.resolve({ id: "not-an-id" }), searchParams: Promise.resolve({}) }));
  });
});

describe("contract lists", () => {
  it("list offers under their tab for both sides", async () => {
    const { client, freelancer } = await offer();
    await signIn(freelancer.email);
    const projects = text(
      html(await FreelancerProjectsPage({ params: Promise.resolve({}), searchParams: Promise.resolve({ tab: "offers" }) }), freelancer.actor),
    );
    expect(projects).toContain("Marketing site rebuild");
    expect(projects).toContain("Accept or decline the offer");

    await signIn(client.email);
    const contracts = text(
      html(await ClientContractsPage({ params: Promise.resolve({}), searchParams: Promise.resolve({ tab: "offers" }) }), client.actor),
    );
    expect(contracts).toContain("Marketing site rebuild");
    const empty = text(
      html(await ClientContractsPage({ params: Promise.resolve({}), searchParams: Promise.resolve({ tab: "completed" }) }), client.actor),
    );
    expect(empty).toContain("No completed contracts yet");
  });
});

describe("hire page", () => {
  it("prefills the offer from the proposal", async () => {
    await createPlatformSettings({ features: { milestonePaymentsMode: "OFF_PLATFORM" } });
    const { client, proposal } = await parties();
    await signIn(client.email);
    const page = await NewContractPage({ params: Promise.resolve({}), searchParams: Promise.resolve({ proposal: proposal._id.toHexString() }) });
    const view = text(html(page, client.actor));
    expect(view).toContain("Send a contract offer");
    expect(view).toContain("Send offer");
    expect(view).toContain("Matches the contract amount.");
    expect(view).toContain("Vikram Shah");
    expect(view).toContain("You settle payments directly with each other, outside FORGE.");
  });

  // A sample account's offer must keep its job's title (§17) and the form has no title input, so the title the page
  // prefills is what the action receives: it has to be one the service accepts.
  it("prefills a sample account's offer with its job's title, and the action sends it", async () => {
    await createPlatformSettings({ features: { showcaseLogins: true, milestonePaymentsMode: "OFF_PLATFORM" } });
    const created = await createPasswordUser({ role: "CLIENT", fullName: "Asha Rao", isDemo: true, isShowcase: true });
    const client = await UserModel.findById(created.userId).orFail();
    await createClientProfile({ user: client._id, isDemo: true });
    const freelancer = await createFreelancerProfile({ isDemo: true });
    const job = await createJob({ client: client._id, title: "Marketing site rebuild", isDemo: true });
    const proposal = await createProposal({ job: job._id, freelancer: freelancer.user, bidAmount: 3_000_000, isDemo: true });
    await signIn(created.email);

    const page = await NewContractPage({ params: Promise.resolve({}), searchParams: Promise.resolve({ proposal: proposal._id.toHexString() }) });
    const form = findHireForm(page);
    if (!form) throw new Error("The hire page rendered no HireForm");
    expect(form.props.defaults.title).toBe(job.title);
    const markup = html(page, await memberActor(client));
    expect(markup).not.toContain('name="title"');
    expect(text(markup)).toContain(job.title);
    expect(text(markup)).toContain(SAMPLE_ACCOUNT_REFUSALS.contractTitle);

    // The form sends its values as they are (form.getValues()): the prefill, title included.
    expect(await createContractAction(form.props.defaults)).toMatchObject({ ok: true, message: "Contract offer sent." });
    expect(await ContractModel.findOne({ proposal: proposal._id }).orFail().lean()).toMatchObject({
      title: job.title,
      status: "PENDING_ACCEPTANCE",
      isDemo: true,
    });
  });

  it("explains what to do without a proposal and refuses a proposal of someone else's job", async () => {
    const { proposal } = await parties();
    const other = await account("CLIENT", "Nisha Kapoor");
    await signIn(other.email);
    const missing = await NewContractPage({ params: Promise.resolve({}), searchParams: Promise.resolve({}) });
    expect(text(html(missing, other.actor))).toContain("Choose a proposal first");
    await expectNotFound(
      NewContractPage({ params: Promise.resolve({}), searchParams: Promise.resolve({ proposal: proposal._id.toHexString() }) }),
    );
  });
});
