// What: a client reviewing the proposals of one job through the real UI (/client/jobs/<id>?tab=applicants): the applicant list, the side-by-side comparison, the proposal drawer's shortlist, private note and decline, and the freelancer's public profile.
// Inputs: a Playwright page signed in as the job's client (a paying member), the job id, freelancer names as the app shows them, and optional messages.
// Outputs: the browser on the job's applicants tab (with the drawer or comparison open where the helper says so); every change is checked on the page.
import { expect, type Locator, type Page } from "@playwright/test";
import { mainHeading } from "./ui";

/**
 * The job's "Applicants" tab (from the job sections, not the sidebar's
 * "Applicants" page). Loads the job page first unless it is already open
 * without a drawer or comparison (an open drawer is modal and hides the tabs).
 */
export async function openApplicantsTab(page: Page, jobId: string): Promise<void> {
  const url = new URL(page.url());
  if (url.pathname !== `/client/jobs/${jobId}` || url.searchParams.has("proposal")) await page.goto(`/client/jobs/${jobId}`);
  await page.getByRole("navigation", { name: "Job sections" }).getByRole("link", { name: /^Applicants/ }).click();
  await page.waitForURL((next) => next.searchParams.get("tab") === "applicants" && !next.searchParams.has("proposal") && !next.searchParams.has("compare"));
}

/** One applicant row of the applicants tab, found by the freelancer's name link. */
export function applicantRow(page: Page, freelancerName: string): Locator {
  return page.getByRole("listitem").filter({ has: page.getByRole("link", { name: freelancerName, exact: true }) });
}

/** Ticks the applicants and opens the comparison; returns the comparison table ("Proposals compared side by side"). */
export async function compareApplicants(page: Page, jobId: string, freelancerNames: readonly string[]): Promise<Locator> {
  await openApplicantsTab(page, jobId);
  for (const name of freelancerNames) {
    const box = page.getByRole("checkbox", { name: `Select ${name} to compare` });
    await box.check();
    await expect(box).toBeChecked();
  }
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await page.waitForURL((url) => (url.searchParams.get("compare") ?? "").split(",").length === freelancerNames.length);
  await expect(page.getByRole("heading", { name: `Comparing ${freelancerNames.length} proposals` })).toBeVisible();
  const table = page.getByRole("table", { name: "Proposals compared side by side" });
  await expect(table).toBeVisible();
  return table;
}

/** Leaves the comparison ("Close comparison"). */
export async function closeComparison(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Close comparison" }).click();
  await page.waitForURL((url) => !url.searchParams.has("compare"));
  await expect(page.getByRole("table", { name: "Proposals compared side by side" })).toHaveCount(0);
}

/** Drawer: "Shortlist" (the freelancer is told), then the button turns into "Remove from shortlist". */
export async function shortlistInDrawer(drawer: Locator): Promise<void> {
  await drawer.getByRole("button", { name: "Shortlist", exact: true }).click();
  await expect(drawer.getByRole("button", { name: "Remove from shortlist" })).toBeVisible();
  await expect(drawer.getByText("Shortlisted", { exact: true }).first()).toBeVisible();
}

/** Drawer: saves the client's private note (never shown to the freelancer). */
export async function savePrivateNote(drawer: Locator, note: string): Promise<void> {
  const field = drawer.getByRole("textbox", { name: /^Private note/ });
  await field.fill(note);
  const save = drawer.getByRole("button", { name: "Save note" });
  await save.click();
  // The form resets to the saved value, which disables "Save note" again.
  await expect(save).toBeDisabled();
  await expect(field).toHaveValue(note);
}

/** Drawer: "Decline" with an optional message; the proposal ends "Not selected" and the review buttons disappear. */
export async function declineInDrawer(page: Page, drawer: Locator, freelancerName: string, message?: string): Promise<void> {
  await drawer.getByRole("button", { name: "Decline", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `Decline ${freelancerName}'s proposal?` });
  await expect(dialog).toBeVisible();
  if (message !== undefined) await dialog.getByRole("textbox", { name: /^Message to the freelancer/ }).fill(message);
  await dialog.getByRole("button", { name: "Decline proposal" }).click();
  await expect(dialog).toBeHidden();
  await expect(drawer.getByText("Not selected", { exact: true }).first()).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Decline", exact: true })).toHaveCount(0);
  await expect(drawer.getByRole("link", { name: "Hire" })).toHaveCount(0);
}

/** Drawer: "Profile" opens the freelancer's public profile (/freelancers/<username>); returns the username. */
export async function openApplicantProfile(page: Page, drawer: Locator, freelancerName: string): Promise<string> {
  await drawer.getByRole("link", { name: "Profile", exact: true }).click();
  await page.waitForURL(/\/freelancers\/[^/?#]+$/);
  await expect(mainHeading(page)).toHaveText(freelancerName);
  return decodeURIComponent(new URL(page.url()).pathname.split("/")[2] ?? "");
}
