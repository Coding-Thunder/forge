// What: hiring and contract flows through the real UI: the client opens an applicant's proposal and sends a contract offer with milestones; the freelancer accepts it, starts, submits and resubmits milestones and confirms payments; the client requests changes, approves milestones, records payments made outside FORGE, completes the contract; either party leaves a review.
// Inputs: a Playwright page signed in as the right party (paying members), the job / proposal / contract ids from earlier flows, milestone titles and amounts.
// Outputs: the browser on the contract page after each step, with the milestone's new status checked on the page; the contract id where one is created.
import { expect, type Locator, type Page } from "@playwright/test";
import type { FilePayload } from "../files";
import { openApplicantsTab } from "./applicants";
import { chooseFile, confirmDialog, mainHeading } from "./ui";

/** Client: the job's "Applicants" tab (not the sidebar's "Applicants" page), then the freelancer's proposal drawer. Returns the drawer. */
export async function openApplicant(page: Page, jobId: string, freelancerName: string): Promise<Locator> {
  await openApplicantsTab(page, jobId);
  await page.getByRole("link", { name: freelancerName, exact: true }).click();
  const drawer = page.getByRole("dialog", { name: freelancerName });
  await expect(drawer).toBeVisible();
  return drawer;
}

export interface MilestoneInput {
  title: string;
  amount: string;
  description?: string;
}

export interface OfferInput {
  title?: string;
  amount: string;
  milestones: MilestoneInput[];
}

/** Fills milestone `index` (0-based) of the hire form, adding a row when needed. */
async function fillMilestone(page: Page, index: number, milestone: MilestoneInput): Promise<void> {
  let group = page.getByRole("group", { name: `Milestone ${index + 1}`, exact: true });
  if ((await group.count()) === 0) {
    await page.getByRole("button", { name: "Add milestone" }).click();
    group = page.getByRole("group", { name: `Milestone ${index + 1}`, exact: true });
  }
  await expect(group).toBeVisible();
  await group.getByRole("textbox", { name: "Title", exact: true }).fill(milestone.title);
  await group.getByRole("textbox", { name: "Amount", exact: true }).fill(milestone.amount);
  if (milestone.description !== undefined) await group.getByRole("textbox", { name: /^What is included/ }).fill(milestone.description);
}

/**
 * Client, from the proposal drawer: "Hire" opens the offer form (prefilled
 * from the proposal); sets the amount and milestones and sends the offer.
 * Ends on /client/contracts/<id>; returns the contract id.
 */
export async function sendOffer(page: Page, drawer: Locator, offer: OfferInput): Promise<string> {
  await drawer.getByRole("link", { name: "Hire" }).click();
  await page.waitForURL(/\/client\/contracts\/new\?proposal=[a-f0-9]{24}/);
  await expect(mainHeading(page)).toHaveText("Send a contract offer");
  if (offer.title !== undefined) await page.getByRole("textbox", { name: "Contract title" }).fill(offer.title);
  await page.getByRole("textbox", { name: "Contract amount" }).fill(offer.amount);
  for (const [index, milestone] of offer.milestones.entries()) await fillMilestone(page, index, milestone);
  await page.getByRole("button", { name: "Send offer" }).click();
  await page.waitForURL(/\/client\/contracts\/[a-f0-9]{24}$/);
  const contractId = /\/client\/contracts\/([a-f0-9]{24})$/.exec(page.url())?.[1];
  if (!contractId) throw new Error(`sendOffer: no contract id in ${page.url()}`);
  return contractId;
}

/** A milestone card on the contract page ("Milestone 1: <title>"). */
export function milestoneCard(page: Page, title: string): Locator {
  return page.getByRole("article", { name: new RegExp(`^Milestone \\d+: ${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) });
}

/** Waits until a milestone shows `status` (and, when given, the payment badge). */
export async function expectMilestoneStatus(page: Page, title: string, status: string, payment?: string): Promise<void> {
  const card = milestoneCard(page, title);
  await expect(card.getByText(status, { exact: true })).toBeVisible();
  if (payment) await expect(card.getByText(payment, { exact: true })).toBeVisible();
}

/** Freelancer, on the contract page: "Accept offer" and its confirmation. */
export async function acceptOffer(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Accept offer" }).click();
  await confirmDialog(page, "Accept this offer?", "Accept offer");
  await expect(page.getByText("Offer accepted").first()).toBeVisible();
}

/** Freelancer: "Start work" on a milestone. */
export async function startMilestone(page: Page, title: string): Promise<void> {
  await milestoneCard(page, title).getByRole("button", { name: `Start work on ${title}` }).click();
  await expectMilestoneStatus(page, title, "In progress");
}

/**
 * Freelancer: "Submit work" with a note (and optionally links and a
 * deliverable file). `resubmit: true` answers a change request instead
 * ("Submit changes", which also shows what the client asked for).
 */
export async function submitMilestoneWork(
  page: Page,
  title: string,
  input: { note: string; links?: string; file?: FilePayload; resubmit?: boolean },
): Promise<void> {
  const label = input.resubmit ? "Submit changes" : "Submit work";
  await milestoneCard(page, title).getByRole("button", { name: label, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: input.resubmit ? "Submit the changes" : "Submit work for review" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox", { name: "Note to the client" }).fill(input.note);
  if (input.links !== undefined) await dialog.getByRole("textbox", { name: /^Links/ }).fill(input.links);
  if (input.file) {
    await chooseFile(dialog.getByRole("button", { name: /^Choose files?$/ }), input.file);
    await expect(dialog.getByRole("button", { name: `Remove ${input.file.name}` })).toBeVisible();
  }
  await dialog.getByRole("button", { name: label, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expectMilestoneStatus(page, title, "Submitted for review");
}

/** Client: sends a submitted milestone back with what needs to change (at least 10 characters). */
export async function requestMilestoneChanges(page: Page, title: string, note: string): Promise<void> {
  await milestoneCard(page, title).getByRole("button", { name: `Request changes to ${title}` }).click();
  await confirmDialog(page, "Request changes", "Send request", async (dialog) => {
    await dialog.getByRole("textbox", { name: "What needs to change" }).fill(note);
  });
  await expectMilestoneStatus(page, title, "Changes requested");
}

/** Client, once every milestone is approved: "Complete contract" and its confirmation. */
export async function completeContract(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Complete contract", exact: true }).click();
  await confirmDialog(page, "Complete this contract?", "Complete contract");
  await expect(page.getByText(/^Contract completed on /).first()).toBeVisible();
}

/** Either party, on a completed contract: rates the other one (stars) with an optional comment and publishes the review. */
export async function leaveReview(page: Page, input: { rating: 1 | 2 | 3 | 4 | 5; comment?: string }): Promise<Locator> {
  const reviews = page.getByRole("region", { name: "Reviews", exact: true });
  const starName = new RegExp(`^${input.rating} stars?,`);
  const star = reviews.getByRole("radio", { name: starName });
  // The radio is visually hidden; the star icon people click is its label.
  await reviews.locator("label").filter({ has: page.getByRole("radio", { name: starName }) }).click();
  await expect(star).toBeChecked();
  if (input.comment !== undefined) await reviews.getByRole("textbox", { name: /^Comment/ }).fill(input.comment);
  await reviews.getByRole("button", { name: "Publish review" }).click();
  await expect(reviews.getByRole("button", { name: "Publish review" })).toHaveCount(0);
  await expect(reviews.getByRole("img", { name: `Rated ${input.rating} out of 5` }).first()).toBeVisible();
  if (input.comment) await expect(reviews.getByText(input.comment, { exact: true })).toBeVisible();
  return reviews;
}

/** Client: approve a submitted milestone (with optional feedback). */
export async function approveMilestone(page: Page, title: string, feedback?: string): Promise<void> {
  await milestoneCard(page, title).getByRole("button", { name: `Approve ${title}` }).click();
  await confirmDialog(page, "Approve this milestone?", "Approve milestone", async (dialog) => {
    if (feedback) await dialog.getByRole("textbox").fill(feedback);
  });
  await expectMilestoneStatus(page, title, "Approved", "Not paid yet");
}

/** Client: record that an approved milestone was paid outside FORGE. */
export async function recordMilestonePayment(page: Page, title: string, reference?: string): Promise<void> {
  await milestoneCard(page, title).getByRole("button", { name: `Record payment for ${title}` }).click();
  await confirmDialog(page, "Record a payment made outside FORGE", "Record payment", async (dialog) => {
    if (reference) await dialog.getByRole("textbox", { name: /^Payment reference/ }).fill(reference);
  });
  await expectMilestoneStatus(page, title, "Approved", "Recorded as paid outside FORGE");
}

/** Freelancer: confirm receipt of a payment the client recorded. */
export async function confirmMilestonePayment(page: Page, title: string): Promise<void> {
  await milestoneCard(page, title).getByRole("button", { name: `Confirm payment received for ${title}` }).click();
  await confirmDialog(page, "Confirm you received this payment?", "Confirm receipt");
  await expectMilestoneStatus(page, title, "Approved", "Paid outside FORGE, receipt confirmed");
}
