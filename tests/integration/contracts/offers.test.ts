import { createElement, type ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { describe, expect, it, vi } from "vitest";
import { HireForm } from "@/components/contracts/hire-form";
import { toClientViewer } from "@/components/layout/client-viewer";
import { toRoute } from "@/components/layout/nav";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { contractTitleFromJob, createContractSchema } from "@/lib/validation/contracts";
import {
  ConflictError,
  DemoRestrictedError,
  EmailNotVerifiedError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/errors";
import { ContractModel } from "@/server/models/contract";
import { JobModel } from "@/server/models/job";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import { ProposalModel } from "@/server/models/proposal";
import { SAMPLE_ACCOUNT_REFUSALS } from "@/server/security/demo-guard";
import {
  acceptOffer,
  createContractFromProposal,
  declineOffer,
  withdrawOffer,
} from "@/server/services/contracts/service";
import { createProposal } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import {
  clientMember,
  contractForm,
  contractInput,
  freelancerMember,
  hireSetup,
  notificationsOf,
  offerSetup,
  type Member,
} from "./helpers";

vi.mock("@/server/services/messaging/service", () => ({
  ensureConversation: vi.fn(async () => ({ conversationId: "64b7f0c2a1b2c3d4e5f60799" })),
  postSystemMessage: vi.fn(async () => undefined),
}));

// The shared next/navigation mock plus the client hooks the hire form calls.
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
    usePathname: () => "/client/contracts/new",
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

/** The hire form as `member` sees it, prefilled with `title`, rendered to HTML. */
function hireFormHtml(member: Member, proposalId: string, title: string): string {
  const form = createElement(HireForm, {
    defaults: contractForm(proposalId, { title }),
    type: "FIXED",
    freelancerName: "Vikram Shah",
    bidText: "Their bid: ₹30,000, delivery in 14 days.",
    today: "2026-12-15",
    cancelHref: toRoute("/client/contracts"),
  });
  return renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: ROUTER },
      createElement(ViewerProvider, { viewer: toClientViewer(member.actor) } as ComponentProps<typeof ViewerProvider>, form),
    ),
  );
}

function text(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

describe("createContractFromProposal", () => {
  it("hires from a shortlisted proposal too", async () => {
    const { client, proposal } = await hireSetup();
    await ProposalModel.updateOne({ _id: proposal._id }, { $set: { status: "SHORTLISTED" } });
    const { contractId } = await createContractFromProposal(client.actor, contractInput(proposal._id.toHexString()));
    expect((await ProposalModel.findById(proposal._id).orFail().lean()).status).toBe("ACCEPTED");
    expect(await ContractModel.countDocuments({ _id: contractId })).toBe(1);
  });

  it("requires the milestones of a fixed-price contract to add up to the amount", async () => {
    const { client, proposal } = await hireSetup();
    const form = {
      proposalId: proposal._id.toHexString(),
      title: "Marketing site rebuild",
      terms: "Deliver the agreed scope in two milestones. Each milestone is reviewed within three working days.",
      type: "FIXED" as const,
      amount: "30000",
      startDate: "2026-12-15",
      deadline: null,
      milestones: [{ title: "Everything", amount: "29999.99", dueDate: null }],
    };
    const parsed = createContractSchema.safeParse(form);
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues[0]?.path).toEqual(["milestones"]);

    // The service checks again (callers other than the action).
    const input = createContractSchema.parse({ ...form, milestones: [{ title: "Everything", amount: "30000" }] });
    const error = await catchError(
      createContractFromProposal(client.actor, {
        ...input,
        milestones: input.milestones.map((milestone) => ({ ...milestone, amount: 2_999_999 })),
      }),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(await ContractModel.countDocuments()).toBe(0);
    expect((await ProposalModel.findById(proposal._id).orFail().lean()).status).toBe("SUBMITTED");
  });

  it("keeps amounts in paise exactly", async () => {
    const { client, proposal } = await hireSetup();
    const input = contractInput(proposal._id.toHexString(), {
      amount: "1000.10",
      milestones: [
        { title: "Part one", amount: "500.05" },
        { title: "Part two", amount: "500.05" },
      ],
    });
    expect(input.amount).toBe(100_010);
    const { contractId } = await createContractFromProposal(client.actor, input);
    const milestones = await MilestoneModel.find({ contract: contractId }).lean();
    expect(milestones.map((milestone) => milestone.amount)).toEqual([50_005, 50_005]);
    expect((await ContractModel.findById(contractId).orFail().lean()).amount).toBe(100_010);
  });

  it("takes the contract type from the job", async () => {
    const { client, proposal } = await hireSetup({ type: "FIXED" });
    const error = await catchError(
      createContractFromProposal(
        client.actor,
        contractInput(proposal._id.toHexString(), { type: "HOURLY", amount: "1500", milestones: [{ title: "Week 1", amount: "60000" }] }),
      ),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).fieldErrors).toHaveProperty("type");
  });

  it("refuses proposals that are not the client's, not open, or from another realm", async () => {
    const { client, proposal } = await hireSetup();
    const otherClient = await clientMember();
    expect(await catchError(createContractFromProposal(otherClient.actor, contractInput(proposal._id.toHexString())))).toBeInstanceOf(
      NotFoundError,
    );

    const freelancer = await freelancerMember();
    expect(await catchError(createContractFromProposal(freelancer.actor, contractInput(proposal._id.toHexString())))).toBeInstanceOf(
      ForbiddenError,
    );

    await ProposalModel.updateOne({ _id: proposal._id }, { $set: { status: "WITHDRAWN" } });
    expect(await catchError(createContractFromProposal(client.actor, contractInput(proposal._id.toHexString())))).toBeInstanceOf(
      ConflictError,
    );

    const demo = await hireSetup({ isDemo: true });
    const realActor = { ...demo.client.actor, isDemo: false };
    expect(await catchError(createContractFromProposal(realActor, contractInput(demo.proposal._id.toHexString())))).toBeInstanceOf(
      DemoRestrictedError,
    );
    expect(await ContractModel.countDocuments()).toBe(0);
  });

  it("needs a verified email address", async () => {
    const { client, proposal } = await hireSetup();
    const unverified = { ...client.actor, emailVerified: false };
    expect(await catchError(createContractFromProposal(unverified, contractInput(proposal._id.toHexString())))).toBeInstanceOf(
      EmailNotVerifiedError,
    );
    expect(await ContractModel.countDocuments()).toBe(0);
  });

  it("refuses freelancers whose account is not active", async () => {
    const { client, proposal, freelancer } = await hireSetup();
    await freelancer.user.updateOne({ $set: { status: "SUSPENDED" } });
    expect(await catchError(createContractFromProposal(client.actor, contractInput(proposal._id.toHexString())))).toBeInstanceOf(
      ConflictError,
    );
  });

  it("lets only one of two simultaneous offers for a proposal through", async () => {
    const { client, proposal } = await hireSetup();
    const input = contractInput(proposal._id.toHexString());
    const results = await Promise.allSettled([
      createContractFromProposal(client.actor, input),
      createContractFromProposal(client.actor, input),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect(rejected?.status === "rejected" ? rejected.reason : null).toBeInstanceOf(ConflictError);
    expect(await ContractModel.countDocuments()).toBe(1);
    expect(await MilestoneModel.countDocuments()).toBe(2);
  });

  it("works in the demo realm for demo accounts", async () => {
    const { client, freelancer, job, proposal } = await hireSetup({ isDemo: true });
    const { contractId } = await createContractFromProposal(client.actor, contractInput(proposal._id.toHexString(), { title: job.title }));
    expect(await ContractModel.findById(contractId).orFail().lean()).toMatchObject({ isDemo: true });
    expect(await MilestoneModel.countDocuments({ contract: contractId, isDemo: true })).toBe(2);
    await acceptOffer(freelancer.actor, contractId);
    expect((await ContractModel.findById(contractId).orFail().lean()).status).toBe("ACTIVE");
  });

  // Every visitor shares the sample accounts, and review cards on profile pages show the contract title (§17).
  it("refuses a changed contract title from a sample account and creates nothing", async () => {
    const { client, freelancer, job, proposal } = await hireSetup({ isDemo: true });
    const error = await catchError(
      createContractFromProposal(client.actor, contractInput(proposal._id.toHexString(), { title: `${job.title}, with my own words` })),
    );
    expect(error).toBeInstanceOf(DemoRestrictedError);
    expect((error as DemoRestrictedError).message).toBe(SAMPLE_ACCOUNT_REFUSALS.contractTitle);
    expect(await ContractModel.countDocuments()).toBe(0);
    expect(await MilestoneModel.countDocuments()).toBe(0);
    expect((await ProposalModel.findById(proposal._id).orFail().lean()).status).toBe("SUBMITTED");
    expect(await notificationsOf(freelancer.user._id, "CONTRACT_OFFERED")).toHaveLength(0);
  });

  // The hire page's own prefill, sent through the action, is tested in pages.test.ts ("hire page").
  it("accepts a sample account's offer whose title is contractTitleFromJob of the job's title", async () => {
    const { client, job, proposal } = await hireSetup({ isDemo: true });
    const { contractId } = await createContractFromProposal(
      client.actor,
      contractInput(proposal._id.toHexString(), { title: contractTitleFromJob(job.title) }),
    );
    expect(await ContractModel.findById(contractId).orFail().lean()).toMatchObject({
      title: job.title,
      status: "PENDING_ACCEPTANCE",
      isDemo: true,
    });
  });

  it("lets a real client change the contract title", async () => {
    const { client, job, proposal } = await hireSetup();
    const title = "Booking dashboard, first release";
    expect(job.title).not.toBe(title);
    const { contractId } = await createContractFromProposal(client.actor, contractInput(proposal._id.toHexString(), { title }));
    expect((await ContractModel.findById(contractId).orFail().lean()).title).toBe(title);
  });
});

describe("the hire form", () => {
  it("shows a sample account the job's title as text, with no title input", async () => {
    const { client, job, proposal } = await hireSetup({ isDemo: true });
    const html = hireFormHtml(client, proposal._id.toHexString(), job.title);
    expect(html).not.toContain('name="title"');
    expect(text(html)).toContain(job.title);
    expect(text(html)).toContain(SAMPLE_ACCOUNT_REFUSALS.contractTitle);
  });

  it("lets a real client edit the title", async () => {
    const { client, job, proposal } = await hireSetup();
    const html = hireFormHtml(client, proposal._id.toHexString(), job.title);
    expect(html).toContain('name="title"');
    expect(text(html)).not.toContain(SAMPLE_ACCOUNT_REFUSALS.contractTitle);
  });
});

describe("declining and withdrawing offers", () => {
  it("declining puts the proposal back on the shortlist and cancels the planned milestones", async () => {
    const { client, freelancer, proposal, contractId } = await offerSetup();
    await declineOffer(freelancer.actor, { contractId, reason: "The timeline does not work for me." });
    const contract = await ContractModel.findById(contractId).orFail().lean();
    expect(contract.status).toBe("DECLINED");
    expect(contract.statusHistory.at(-1)).toMatchObject({ status: "DECLINED", note: "The timeline does not work for me." });
    const reverted = await ProposalModel.findById(proposal._id).orFail().lean();
    expect(reverted.status).toBe("SHORTLISTED");
    expect(reverted.contract).toBeNull();
    expect(await MilestoneModel.countDocuments({ contract: contractId, status: "CANCELLED" })).toBe(2);
    expect(await notificationsOf(client.user._id, "CONTRACT_DECLINED")).toHaveLength(1);

    // The client can hire the freelancer again with a new offer.
    const again = await createContractFromProposal(client.actor, contractInput(proposal._id.toHexString()));
    expect(again.contractId).not.toBe(contractId);
  });

  it("withdrawing cancels the offer and gives the proposal back", async () => {
    const { client, freelancer, proposal, contractId } = await offerSetup();
    await withdrawOffer(client.actor, { contractId, reason: "We changed the scope of the project." });
    const contract = await ContractModel.findById(contractId).orFail().lean();
    expect(contract.status).toBe("CANCELLED");
    expect(contract.cancellation).toMatchObject({ reason: "We changed the scope of the project." });
    expect(contract.cancellation?.by.equals(client.user._id)).toBe(true);
    expect((await ProposalModel.findById(proposal._id).orFail().lean()).status).toBe("SHORTLISTED");
    expect(await notificationsOf(freelancer.user._id, "CONTRACT_CANCELLED")).toHaveLength(1);
  });

  it("only the right party can accept, decline or withdraw, and only while the offer is open", async () => {
    const { client, freelancer, contractId, job } = await offerSetup();
    expect(await catchError(acceptOffer(client.actor, contractId))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(declineOffer(client.actor, { contractId, reason: "Not needed any more." }))).toBeInstanceOf(ForbiddenError);
    expect(await catchError(withdrawOffer(freelancer.actor, { contractId, reason: "Not needed any more." }))).toBeInstanceOf(
      ForbiddenError,
    );

    await acceptOffer(freelancer.actor, contractId);
    expect(await catchError(acceptOffer(freelancer.actor, contractId))).toBeInstanceOf(ConflictError);
    expect(await catchError(declineOffer(freelancer.actor, { contractId, reason: "Changed my mind." }))).toBeInstanceOf(ConflictError);
    expect(await catchError(withdrawOffer(client.actor, { contractId, reason: "Changed my mind." }))).toBeInstanceOf(ConflictError);
    expect((await JobModel.findById(job._id).orFail().lean()).hiredCount).toBe(1);
  });

  it("lets only one of a simultaneous accept and withdraw win", async () => {
    const { client, freelancer, contractId, job } = await offerSetup();
    const results = await Promise.allSettled([
      acceptOffer(freelancer.actor, contractId),
      withdrawOffer(client.actor, { contractId, reason: "We found someone else." }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const contract = await ContractModel.findById(contractId).orFail().lean();
    const job2 = await JobModel.findById(job._id).orFail().lean();
    if (contract.status === "ACTIVE") expect(job2.hiredCount).toBe(1);
    else expect(job2.hiredCount).toBe(0);
  });

  it("does not let a second proposal on the same job reuse the first one's offer", async () => {
    const { client, job, contractId } = await offerSetup();
    const other = await freelancerMember();
    const second = await createProposal({ job: job._id, freelancer: other.user._id });
    const { contractId: secondContract } = await createContractFromProposal(client.actor, contractInput(second._id.toHexString()));
    expect(secondContract).not.toBe(contractId);
    expect(await NotificationModel.countDocuments({ user: other.user._id, type: "CONTRACT_OFFERED" })).toBe(1);
  });
});
