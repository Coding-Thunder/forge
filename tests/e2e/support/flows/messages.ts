// What: messaging through the real UI: start a conversation with a "Message" button (proposal drawer, contract page), open one from the conversation list, send a message, wait for the other side's message (the thread polls every 5 s).
// Inputs: a Playwright page signed in as a paying member, the other person's full name and the message text.
// Outputs: the browser on the role's messages page with the conversation open; a sent message visible in the thread's log and stored by the server (receipt "Sent" or "Seen").
import { expect, type Locator, type Page } from "@playwright/test";
import { escapeRegExp } from "./ui";

const MESSAGES_PATH = /\/(dashboard|client)\/messages(\?|$)/;

/** The open conversation's message log ("Messages with <name>"). */
export function messageLog(page: Page, otherName: string): Locator {
  return page.getByRole("log", { name: `Messages with ${otherName}` });
}

/** Clicks a MessageButton (`label`, e.g. "Message", "Message client") inside `scope` and waits for the conversation to open. */
export async function startConversation(page: Page, scope: Locator | Page, label: string, otherName: string): Promise<void> {
  await scope.getByRole("button", { name: label, exact: true }).click();
  await page.waitForURL(MESSAGES_PATH);
  await expect(page.getByRole("form", { name: `Message ${otherName}` })).toBeVisible();
}

/** Opens the messages page of the role and the conversation with `otherName` from the list. */
export async function openConversation(page: Page, path: "/dashboard/messages" | "/client/messages", otherName: string): Promise<void> {
  await page.goto(path);
  await page.getByRole("complementary", { name: "Conversations" }).getByRole("link", { name: new RegExp(escapeRegExp(otherName)) }).click();
  await expect(page.getByRole("form", { name: `Message ${otherName}` })).toBeVisible();
}

/**
 * Types and sends a message in the open conversation and waits until the
 * server has stored it: the copy shows at once with the receipt "Sending"
 * (optimistic), which becomes "Sent" (or "Seen") when the send succeeds.
 */
export async function sendMessage(page: Page, otherName: string, text: string): Promise<void> {
  const composer = page.getByRole("form", { name: `Message ${otherName}` });
  await composer.getByRole("textbox", { name: `Message ${otherName}` }).fill(text);
  await composer.getByRole("button", { name: "Send message" }).click();
  const log = messageLog(page, otherName);
  await expect(log.getByText(text, { exact: true })).toBeVisible();
  await expect(log).toContainText(/· (Sent|Seen)/);
}

/** Waits for a message from the other side (the thread polls every 5 s). */
export async function expectMessage(page: Page, otherName: string, text: string): Promise<void> {
  await expect(messageLog(page, otherName).getByText(text, { exact: true })).toBeVisible({ timeout: 20_000 });
}
