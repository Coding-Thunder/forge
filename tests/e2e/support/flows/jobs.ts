// What: job flows through the real UI: a client posts a job (/client/jobs/create), edits, pauses and reopens it; a freelancer searches /jobs with filters (sidebar or the mobile filter sheet), opens a job and sends a proposal (/jobs/<slug>/apply).
// Inputs: a Playwright page signed in as a paying member of the right role, and the job or proposal data (defaults for everything but the title).
// Outputs: the browser on the job's page, the search results or the new proposal; ids parsed from the URLs the app navigates to.
import { expect, type Locator, type Page } from "@playwright/test";
import type { FilePayload } from "../files";
import { chooseFile, mainHeading, pickOption, pickOptions, selectOption } from "./ui";

export interface JobInput {
  title: string;
  description?: string;
  category?: string;
  skills?: string[];
  budgetType?: "Fixed price" | "Hourly";
  budgetMin?: string;
  budgetMax?: string;
  experience?: "Entry level" | "Intermediate" | "Expert";
  duration?: "Less than 1 month" | "1 to 3 months" | "3 to 6 months" | "More than 6 months";
  engagement?: "One-time project" | "Short-term" | "Long-term";
  attachment?: FilePayload;
}

export const DEFAULT_JOB: Required<Omit<JobInput, "title" | "attachment">> = {
  description:
    "We need a checkout page for our spice web shop: product summary, delivery address, Razorpay payment and an order confirmation email. " +
    "The shop runs on Next.js; please keep the code typed and tested.",
  category: "Web development",
  skills: ["TypeScript", "Next.js"],
  budgetType: "Fixed price",
  budgetMin: "8000",
  budgetMax: "15000",
  experience: "Expert",
  duration: "Less than 1 month",
  engagement: "One-time project",
};

export interface PostedJob {
  jobId: string;
  title: string;
}

/** Fills /client/jobs/create and publishes the job; ends on /client/jobs/<id>. */
export async function postJob(page: Page, input: JobInput): Promise<PostedJob> {
  const job = { ...DEFAULT_JOB, ...input };
  await page.goto("/client/jobs/create");
  await expect(mainHeading(page)).toHaveText("Post a job");
  await page.getByRole("textbox", { name: "Job title" }).fill(job.title);
  await page.getByRole("textbox", { name: "Description" }).fill(job.description);
  await selectOption(page, "Category", job.category);
  await pickOptions(page, "Skills", job.skills);
  await page.getByRole("radio", { name: new RegExp(`^${job.budgetType}`) }).check();
  const minLabel = job.budgetType === "Hourly" ? "Minimum hourly rate" : "Minimum budget";
  const maxLabel = job.budgetType === "Hourly" ? "Maximum hourly rate" : "Maximum budget";
  await page.getByRole("textbox", { name: minLabel }).fill(job.budgetMin);
  await page.getByRole("textbox", { name: maxLabel }).fill(job.budgetMax);
  await page.getByRole("radio", { name: new RegExp(`^${job.experience}`) }).check();
  await selectOption(page, "Expected duration", job.duration);
  await selectOption(page, "Engagement", job.engagement);
  if (input.attachment) {
    const section = page.getByRole("region", { name: "Attachments" });
    await chooseFile(section.getByRole("button", { name: /^Choose files?$/ }), input.attachment);
    await expect(section.getByRole("button", { name: `Remove ${input.attachment.name}` })).toBeVisible();
  }
  await page.getByRole("button", { name: "Publish job" }).click();
  await page.waitForURL(/\/client\/jobs\/[a-f0-9]{24}(\?|$)/);
  await expect(mainHeading(page)).toHaveText(job.title);
  const jobId = /\/client\/jobs\/([a-f0-9]{24})/.exec(page.url())?.[1];
  if (!jobId) throw new Error(`postJob: no job id in ${page.url()}`);
  return { jobId, title: job.title };
}

// Client: managing a posted job -----------------------------------------------------------------

export interface JobChanges {
  title?: string;
  description?: string;
  /** Fixed-price jobs: "Minimum budget" / "Maximum budget"; hourly jobs: the hourly rates. */
  budgetMin?: string;
  budgetMax?: string;
  budgetType?: "Fixed price" | "Hourly";
}

/** Client: opens /client/jobs/<id>/edit, changes the given fields and saves; ends on /client/jobs/<id> with the job's title. */
export async function editJob(page: Page, jobId: string, changes: JobChanges): Promise<void> {
  await page.goto(`/client/jobs/${jobId}/edit`);
  await expect(mainHeading(page)).toHaveText("Edit job");
  const title = page.getByRole("textbox", { name: "Job title" });
  if (changes.title !== undefined) await title.fill(changes.title);
  if (changes.description !== undefined) await page.getByRole("textbox", { name: "Description" }).fill(changes.description);
  const hourly = changes.budgetType === "Hourly";
  if (changes.budgetMin !== undefined) await page.getByRole("textbox", { name: hourly ? "Minimum hourly rate" : "Minimum budget" }).fill(changes.budgetMin);
  if (changes.budgetMax !== undefined) await page.getByRole("textbox", { name: hourly ? "Maximum hourly rate" : "Maximum budget" }).fill(changes.budgetMax);
  const expectedTitle = await title.inputValue();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(new RegExp(`/client/jobs/${jobId}(\\?|$)`));
  await expect(mainHeading(page)).toHaveText(expectedTitle);
}

/** The job page's header buttons (the "variant=buttons" JobStatusActions). */
function jobAction(page: Page, name: "Pause" | "Reopen" | "Close" | "Publish"): Locator {
  return page.getByRole("main").getByRole("button", { name, exact: true });
}

/** Client, on /client/jobs/<id>: "Pause" stops new proposals and hides the job until it is reopened. */
export async function pauseJob(page: Page): Promise<void> {
  await jobAction(page, "Pause").click();
  await expect(jobAction(page, "Reopen")).toBeVisible();
  await expect(jobAction(page, "Pause")).toHaveCount(0);
}

/** Client, on /client/jobs/<id>: "Reopen" lists a paused or closed job again. */
export async function reopenJob(page: Page): Promise<void> {
  await jobAction(page, "Reopen").click();
  await expect(jobAction(page, "Pause")).toBeVisible();
  await expect(jobAction(page, "Reopen")).toHaveCount(0);
}

/** Client, on /client/jobs/<id>: the public address of a listed (open, closed or filled) job, from its "View listing" link. */
export async function jobListingPath(page: Page): Promise<string> {
  const href = await page.getByRole("main").getByRole("link", { name: "View listing" }).getAttribute("href");
  if (!href || !/^\/jobs\/[^/?#]+$/.test(href)) throw new Error(`jobListingPath: unexpected "View listing" link ${String(href)}`);
  return href;
}

/** Types into the /jobs search box and waits until the URL carries the query. */
export async function searchJobs(page: Page, query: string): Promise<void> {
  if (new URL(page.url()).pathname !== "/jobs") await page.goto("/jobs");
  await expect(mainHeading(page)).toHaveText("Jobs");
  const box = page.getByRole("searchbox", { name: "Search jobs" });
  await box.fill(query);
  await box.press("Enter");
  await page.waitForURL((url) => url.searchParams.get("q") === query);
}

/** The /jobs filter controls: the sidebar on wide screens, the "Filters" sheet on small ones (closed again with "Show results"). */
export async function withJobFilters(page: Page, apply: (panel: Locator) => Promise<void>): Promise<void> {
  // The sidebar shows from Tailwind's `lg` breakpoint (1024 px); below it the same filters are in a sheet.
  if ((page.viewportSize()?.width ?? 1280) >= 1024) {
    await apply(page.getByRole("complementary", { name: "Job filters" }));
    return;
  }
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  await expect(sheet).toBeVisible();
  await apply(sheet);
  await sheet.getByRole("button", { name: "Show results" }).click();
  await expect(sheet).toBeHidden();
}

/** Ticks a checkbox filter (fieldset `legend`) and waits for the URL parameter. */
export async function checkFilter(panel: Locator, legend: string, option: string, param: string, value: string): Promise<void> {
  await panel.getByRole("group", { name: legend }).getByRole("checkbox", { name: option, exact: true }).check();
  await panel.page().waitForURL((url) => (url.searchParams.get(param) ?? "").split(",").includes(value));
}

/** Picks a radio filter and waits for the URL parameter. */
export async function radioFilter(panel: Locator, legend: string, option: string, param: string, value: string): Promise<void> {
  await panel.getByRole("radiogroup", { name: legend }).getByRole("radio", { name: option, exact: true }).check();
  await panel.page().waitForURL((url) => url.searchParams.get(param) === value);
}

/** Picks the category filter and waits for the URL parameter. */
export async function categoryFilter(panel: Locator, category: string, slug: string): Promise<void> {
  await pickOption(panel, "Category", category);
  await panel.page().waitForURL((url) => url.searchParams.get("category") === slug);
}

/** A job card in search results. */
export function jobCard(page: Page, title: string): Locator {
  return page.getByRole("article", { name: title, exact: true });
}

/** Opens a job from the results; ends on /jobs/<slug>. Returns the slug. */
export async function openJobFromResults(page: Page, title: string): Promise<string> {
  await jobCard(page, title).getByRole("link", { name: title, exact: true }).click();
  await page.waitForURL(/\/jobs\/[^/?]+$/);
  await expect(mainHeading(page)).toHaveText(title);
  return decodeURIComponent(new URL(page.url()).pathname.split("/")[2] ?? "");
}

export interface ProposalInput {
  coverLetter?: string;
  bid: string;
  deliveryDays: string;
  attachment?: FilePayload;
}

export const DEFAULT_COVER_LETTER =
  "I have built three Razorpay checkouts on Next.js, including order emails and webhooks. I would start with the order model and the payment " +
  "flow, share a preview within the first week and keep you posted in the messages here.";

/** From a job page: "Apply now", fill the proposal and send it. Ends on /dashboard/applications/<id>; returns the id. */
export async function applyToJob(page: Page, input: ProposalInput): Promise<string> {
  await page.getByRole("region", { name: "Apply to this job" }).getByRole("link", { name: "Apply now" }).click();
  await page.waitForURL(/\/jobs\/[^/]+\/apply$/);
  await page.getByRole("textbox", { name: "Cover letter" }).fill(input.coverLetter ?? DEFAULT_COVER_LETTER);
  await page.getByRole("textbox", { name: /^Your (bid|hourly rate)$/ }).fill(input.bid);
  await page.getByLabel("Delivery time").fill(input.deliveryDays);
  if (input.attachment) {
    await chooseFile(page.getByRole("button", { name: /^Choose files?$/ }), input.attachment);
    await expect(page.getByRole("button", { name: `Remove ${input.attachment.name}` })).toBeVisible();
  }
  await page.getByRole("button", { name: "Send proposal" }).click();
  await page.waitForURL(/\/dashboard\/applications\/[a-f0-9]{24}$/);
  const proposalId = /\/dashboard\/applications\/([a-f0-9]{24})$/.exec(page.url())?.[1];
  if (!proposalId) throw new Error(`applyToJob: no proposal id in ${page.url()}`);
  return proposalId;
}
