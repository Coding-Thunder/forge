// What: role-based helpers for FORGE's UI in E2E flows: searchable pickers (cmdk comboboxes), Radix selects, file choosers, field errors, description lists, DataTable rows and cells (table or mobile cards), stat cards, toasts and the page's main heading.
// Inputs: a Playwright page (or a container locator) and the visible labels of the controls, options, terms and column headers.
// Outputs: the control ends with the chosen value; locators for values; assertions fail with the label that was looked for.
import { expect, type Locator, type Page } from "@playwright/test";
import type { FilePayload } from "../files";

type Scope = Page | Locator;

function pageOf(scope: Scope): Page {
  return "page" in scope && typeof scope.page === "function" ? scope.page() : (scope as Page);
}

/** Escapes `text` for use inside a RegExp. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Matches exactly `text` (whole accessible name or text content). */
export function exact(text: string): RegExp {
  return new RegExp(`^${escapeRegExp(text)}$`);
}

/**
 * Searchable single or multi picker (`ComboboxField`, `MultiSelectField`,
 * `SkillPickerField`): opens the combobox labelled `label`, types `option`
 * into the search box and picks the option with exactly that text.
 */
export async function pickOption(scope: Scope, label: string | RegExp, option: string, options: { search?: boolean } = {}): Promise<void> {
  const page = pageOf(scope);
  const trigger = scope.getByRole("combobox", { name: label });
  await trigger.click();
  const popover = page.getByRole("dialog").filter({ has: page.getByRole("option") }).last();
  if (options.search ?? true) await popover.getByRole("combobox").fill(option);
  await popover.getByRole("option", { name: exact(option) }).click();
}

/** Several options in a multi picker; closes the popover afterwards. */
export async function pickOptions(scope: Scope, label: string | RegExp, values: readonly string[]): Promise<void> {
  const page = pageOf(scope);
  for (const value of values) {
    const trigger = scope.getByRole("combobox", { name: label });
    if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
    const popover = page.getByRole("dialog").filter({ has: page.getByRole("option") }).last();
    await popover.getByRole("combobox").fill(value);
    await popover.getByRole("option", { name: exact(value) }).click();
  }
  await page.keyboard.press("Escape");
  // Wait until the picker has closed: a click that lands while it is still closing only dismisses it.
  // aria-expanded flips as soon as Escape is handled; the popover stays mounted for its exit animation.
  await expect(scope.getByRole("combobox", { name: label })).not.toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("dialog").filter({ has: page.getByRole("option") })).toHaveCount(0);
}

/** A Radix select (`SelectField`): opens the combobox and picks the option. */
export async function selectOption(scope: Scope, label: string | RegExp, option: string): Promise<void> {
  const page = pageOf(scope);
  await scope.getByRole("combobox", { name: label }).click();
  await page.getByRole("listbox").getByRole("option", { name: exact(option) }).click();
  await expect(page.getByRole("listbox")).toBeHidden();
}

/** Uploads through a `FileUpload` by clicking its "Choose file(s)" button (role-based) and answering the file chooser. */
export async function chooseFile(button: Locator, file: FilePayload | FilePayload[]): Promise<void> {
  const page = button.page();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button.click()]);
  await chooser.setFiles(file);
}

/** The level-1 heading (every FORGE page has exactly one, in its PageHeader). */
export function mainHeading(page: Page): Locator {
  return page.getByRole("heading", { level: 1 });
}

/** A Sonner toast with this text. */
export function toast(page: Page, text: string | RegExp): Locator {
  return page.getByRole("region", { name: /notifications/i }).getByText(text);
}

/**
 * A field the form marked invalid, with `message` in its accessible
 * description (the fields link their error with aria-describedby).
 */
export async function expectFieldError(field: Locator, message: string): Promise<void> {
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(new RegExp(escapeRegExp(message)));
}

/** The value (`<dd>`) next to a term (`<dt>`) of a description list (KeyValueList, DataTable cards). */
export function definitionFor(scope: Scope, term: string): Locator {
  const literal = term.includes('"') ? `concat("${term.split('"').join(`", '"', "`)}")` : `"${term}"`;
  return scope.locator(`xpath=.//dt[normalize-space(.)=${literal}]/following-sibling::dd[1]`);
}

/** Below Tailwind's `md` breakpoint (768 px) DataTables with `mobile="cards"` render a list of cards instead of the table. */
export function usesCardLayout(page: Page): boolean {
  return (page.viewportSize()?.width ?? 1280) < 768;
}

/** The rows of a DataTable (`caption` names the table, or the card list on small screens) that contain `text`. */
export function dataRow(page: Page, caption: string, text: string | RegExp): Locator {
  if (usesCardLayout(page)) {
    return page.getByRole("list", { name: caption, exact: true }).getByRole("listitem").filter({ hasText: text });
  }
  return page.getByRole("table", { name: caption, exact: true }).getByRole("row").filter({ hasText: text });
}

/** One value of a DataTable row by its column header (a cell on wide screens, a `<dd>` in the mobile card). */
export async function dataCell(page: Page, caption: string, row: Locator, header: string): Promise<Locator> {
  if (usesCardLayout(page)) return definitionFor(row, header);
  const headers = (await page.getByRole("table", { name: caption, exact: true }).getByRole("columnheader").allInnerTexts()).map((text) => text.trim());
  const index = headers.indexOf(header);
  if (index === -1) throw new Error(`The table "${caption}" has no column "${header}" (columns: ${headers.join(", ")}).`);
  return row.getByRole("cell").nth(index);
}

/** Answers a ConfirmDialog (an alertdialog named by its title) with its confirm button and waits for it to close. */
export async function confirmDialog(page: Page, title: string, confirmLabel: string, fill?: (dialog: Locator) => Promise<void>): Promise<void> {
  const dialog = page.getByRole("alertdialog", { name: title });
  await expect(dialog).toBeVisible();
  if (fill) await fill(dialog);
  await dialog.getByRole("button", { name: confirmLabel, exact: true }).click();
  await expect(dialog).toBeHidden();
}

/**
 * A StatCard (dashboards, billing pages) inside `scope` shows `value` under
 * `label`. Compares the rendered text (innerText), where the label, the value
 * and the hint are separate lines, so "2" never matches "2 proposals".
 */
export async function expectStatCard(scope: Locator, label: string, value: string): Promise<void> {
  await expect(scope).toContainText(new RegExp(`${escapeRegExp(label)}\\s+${escapeRegExp(value)}(\\s|$)`), { useInnerText: true });
}
