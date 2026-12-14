// What: calls a Next.js server action straight from a spec, the way a browser (or an attacker with a valid session) would: a POST with the `Next-Action` header, so specs can prove the SERVER refuses a mutation even when the UI hides the button.
// Inputs: the action's source file and export name (looked up in the production build's .next/server/server-reference-manifest.json, identical to the copy in .next/standalone that the E2E server runs), the page path to post to, and the action's input; the request uses the page's cookies and client IP.
// Outputs: the action's ActionResult ({ ok: true, data } or { ok: false, error: { code, message } }) parsed from the RSC response, plus the HTTP status and raw body for diagnostics.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { E2E_APP_URL } from "./constants";
import { findProjectRoot } from "./project";

export interface ActionError {
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export type ActionOutcome = { ok: true; data: unknown; message?: string } | { ok: false; error: ActionError };

export interface ServerActionResponse {
  status: number;
  /** The ActionResult the action returned, or null when the body held none (for example an unknown action). */
  result: ActionOutcome | null;
  body: string;
}

interface ManifestEntry {
  filename?: unknown;
  exportedName?: unknown;
}

let manifestCache: Record<string, ManifestEntry> | null = null;

function actionManifest(): Record<string, ManifestEntry> {
  if (manifestCache) return manifestCache;
  const root = findProjectRoot(__dirname);
  const file = path.join(root, ".next", "server", "server-reference-manifest.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read ${file} (build the app with pnpm build first): ${error instanceof Error ? error.message : String(error)}`);
  }
  const node = typeof parsed === "object" && parsed !== null && "node" in parsed ? (parsed as { node: unknown }).node : null;
  if (typeof node !== "object" || node === null) throw new Error(`${file} has no "node" section.`);
  manifestCache = node as Record<string, ManifestEntry>;
  return manifestCache;
}

/** The id of `exportedName` from `file` (e.g. "src/server/actions/admin/settings.ts") in the current production build. */
export function serverActionId(file: string, exportedName: string): string {
  const matches = Object.entries(actionManifest()).filter(([, entry]) => entry.filename === file && entry.exportedName === exportedName);
  if (matches.length !== 1 || !matches[0]) {
    throw new Error(`Server action ${exportedName} from ${file}: ${matches.length} matches in the build manifest (expected 1). Is it imported by a page?`);
  }
  return matches[0][0];
}

function isActionOutcome(value: unknown): value is ActionOutcome {
  if (typeof value !== "object" || value === null || !("ok" in value)) return false;
  const ok = (value as { ok: unknown }).ok;
  if (ok === true) return "data" in value;
  if (ok !== false || !("error" in value)) return false;
  const error = (value as { error: unknown }).error;
  return typeof error === "object" && error !== null && typeof (error as { code?: unknown }).code === "string";
}

/**
 * The ActionResult in a React Server Components response. Each row is
 * `<id>:<json>`; the action's return value is one of them (Next.js 16 sends
 * it as its own row, referenced from row 0 as "$@<id>").
 */
export function parseActionResponse(body: string): ActionOutcome | null {
  for (const line of body.split("\n")) {
    const match = /^[0-9a-f]+:(.*)$/.exec(line);
    if (!match?.[1]) continue;
    const json = match[1];
    if (!json.startsWith("{")) continue;
    let value: unknown;
    try {
      value = JSON.parse(json);
    } catch {
      continue;
    }
    if (isActionOutcome(value)) return value;
    // Some versions inline the result in row 0 under "a".
    if (typeof value === "object" && value !== null && "a" in value && isActionOutcome((value as { a: unknown }).a)) {
      return (value as { a: ActionOutcome }).a;
    }
  }
  return null;
}

export interface CallServerActionOptions {
  /** Source file of the action, relative to the project root. */
  file: string;
  /** Its export name. */
  name: string;
  /** The page to post to (where the UI uses the action), e.g. "/admin/settings". */
  path: string;
  /** The single argument the action takes. */
  input: unknown;
}

/**
 * Posts the action like React's `callServer` does: JSON-encoded arguments
 * (plain objects only: strings starting with "$" would need React's escaping),
 * the `Next-Action` header and a same-origin `Origin`. It goes through
 * `page.request`, so the page's cookies (session, support view) and its
 * client IP apply.
 */
export async function callServerAction(page: Page, options: CallServerActionOptions): Promise<ServerActionResponse> {
  const id = serverActionId(options.file, options.name);
  const response = await page.request.post(options.path, {
    headers: {
      "Next-Action": id,
      Accept: "text/x-component",
      "Content-Type": "text/plain;charset=UTF-8",
      Origin: E2E_APP_URL,
    },
    data: JSON.stringify([options.input]),
    maxRedirects: 0,
  });
  const body = await response.text();
  return { status: response.status(), result: parseActionResponse(body), body };
}

/** Calls the action and returns its error, failing with the raw response when the action did not refuse. */
export async function expectActionRefused(page: Page, options: CallServerActionOptions): Promise<ActionError> {
  const response = await callServerAction(page, options);
  if (!response.result) {
    throw new Error(`${options.name} on ${options.path}: no ActionResult in the response (HTTP ${response.status}): ${response.body.slice(0, 500)}`);
  }
  if (response.result.ok) {
    throw new Error(`${options.name} on ${options.path} was ACCEPTED by the server: ${JSON.stringify(response.result).slice(0, 500)}`);
  }
  return response.result.error;
}
