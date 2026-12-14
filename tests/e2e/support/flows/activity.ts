// What: real marketplace activity for the admin and super admin specs, made through the member UI: a paying client posts jobs, a paying freelancer applies, the client messages the applicant and hires them, a milestone is paid outside FORGE, a dispute is opened and a job is reported.
// Inputs: two member pages (each in its own browser context, see parties.ts), the forge_e2e helper, TestAccounts from the `newAccount` fixture and a run-unique token for titles.
// Outputs: the ids and titles the admin pages are checked against; every step ends with its result visible to the member who acted.
import { expect, type Page } from "@playwright/test";
import type { TestAccount } from "../accounts";
import { toObjectId, type E2EDatabase } from "../db";
import {
  acceptOffer,
  approveMilestone,
  confirmMilestonePayment,
  expectMilestoneStatus,
  openApplicant,
  recordMilestonePayment,
  sendOffer,
  startMilestone,
  submitMilestoneWork,
} from "./contracts";
import { applyToJob, postJob } from "./jobs";
import { createMember, type Member } from "./member";
import { sendMessage, startConversation } from "./messages";
import { selectOption, toast } from "./ui";

export interface MemberPair {
  client: Member;
  freelancer: Member;
}

/** A paying client and a paying freelancer (TEST-mode memberships paid in the Razorpay simulator), created one after the other. */
export async function createMemberPair(
  pages: { client: Page; freelancer: Page },
  db: E2EDatabase,
  accounts: { client: TestAccount; freelancer: TestAccount },
): Promise<MemberPair> {
  const client = await createMember(pages.client, db, accounts.client);
  const freelancer = await createMember(pages.freelancer, db, accounts.freelancer);
  return { client, freelancer };
}

/** The public slug of a job (for /jobs/<slug>). */
export async function jobSlug(db: E2EDatabase, jobId: string): Promise<string> {
  const job = await (await db.collection("jobs")).findOne({ _id: toObjectId(jobId) }, { projection: { slug: 1 } });
  const slug: unknown = job?.slug;
  if (typeof slug !== "string") throw new Error(`jobSlug: job ${jobId} has no slug`);
  return slug;
}

export interface AppliedJob {
  jobId: string;
  slug: string;
  title: string;
  proposalId: string;
}

/** Client posts `title`; the freelancer opens it and sends a proposal. */
export async function postAndApply(pages: { client: Page; freelancer: Page }, db: E2EDatabase, title: string, bid = "12000"): Promise<AppliedJob> {
  const { jobId } = await postJob(pages.client, { title });
  const slug = await jobSlug(db, jobId);
  await pages.freelancer.goto(`/jobs/${slug}`);
  const proposalId = await applyToJob(pages.freelancer, { bid, deliveryDays: "14" });
  return { jobId, slug, title, proposalId };
}

/** Client: messages an applicant from the proposal drawer. */
export async function messageApplicant(client: Page, jobId: string, freelancerName: string, text: string): Promise<void> {
  const drawer = await openApplicant(client, jobId, freelancerName);
  await startConversation(client, drawer, "Message", freelancerName);
  await sendMessage(client, freelancerName, text);
}

/** Client hires the applicant with a one-milestone offer; the freelancer accepts it. Returns the contract id. */
export async function hireApplicant(
  pages: { client: Page; freelancer: Page },
  jobId: string,
  freelancerName: string,
  milestone: { title: string; amount: string },
): Promise<string> {
  const drawer = await openApplicant(pages.client, jobId, freelancerName);
  const contractId = await sendOffer(pages.client, drawer, { amount: milestone.amount, milestones: [milestone] });
  await pages.freelancer.goto(`/dashboard/projects/${contractId}`);
  await acceptOffer(pages.freelancer);
  await expectMilestoneStatus(pages.freelancer, milestone.title, "Not started");
  return contractId;
}

/**
 * The milestone is worked, approved and paid OUTSIDE FORGE: the client
 * records the payment (an off-platform record, never payment volume) and the
 * freelancer confirms receipt.
 */
export async function payMilestoneOffPlatform(pages: { client: Page; freelancer: Page }, contractId: string, title: string, reference: string): Promise<void> {
  await pages.freelancer.goto(`/dashboard/projects/${contractId}`);
  await startMilestone(pages.freelancer, title);
  await submitMilestoneWork(pages.freelancer, title, { note: "The first delivery is ready for review, with notes on how to test it." });
  await pages.client.goto(`/client/contracts/${contractId}`);
  await approveMilestone(pages.client, title);
  await recordMilestonePayment(pages.client, title, reference);
  await pages.freelancer.goto(`/dashboard/projects/${contractId}`);
  await confirmMilestonePayment(pages.freelancer, title);
}

/** A party opens a dispute about the whole contract from the contract page (`contractPath`). */
export async function openDispute(page: Page, contractPath: string, input: { reason: string; description: string }): Promise<void> {
  await page.goto(contractPath);
  await page.getByRole("button", { name: "Open a dispute" }).click();
  const dialog = page.getByRole("dialog", { name: "Open a dispute" });
  await expect(dialog).toBeVisible();
  await selectOption(dialog, "Reason", input.reason);
  await dialog.getByRole("textbox", { name: "What happened" }).fill(input.description);
  await dialog.getByRole("button", { name: "Open dispute", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Dispute opened. The FORGE team will review it.")).toBeVisible();
}

/** A member reports a job from its public page. */
export async function reportJob(page: Page, slug: string, input: { reason: string; details: string }): Promise<void> {
  await page.goto(`/jobs/${slug}`);
  await page.getByRole("main").getByRole("button", { name: "Report", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Report this job" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: input.reason, exact: true }).check();
  await dialog.getByRole("textbox", { name: /^Details/ }).fill(input.details);
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog).toBeHidden();
  await expect(toast(page, "Report sent. Our team will review it.")).toBeVisible();
}
