import { expect } from "vitest";
import {
  flushAfterTasks,
  getHttpAccessFallbackStatus,
  getRedirectStatus,
  getRedirectUrl,
  isHttpAccessFallbackError,
  isRedirectError,
  nextMockState,
  resetNextMocks as resetNextMockState,
  type MockCookieStore,
  type RevalidatedPath,
  type RevalidatedTag,
} from "../setup/next-mocks";

/**
 * Helpers for code that uses next/headers, next/navigation and next/cache
 * (mocked for every test file by tests/setup/test-env.ts).
 *
 * State is reset after every test: set headers and cookies in `beforeEach` or
 * inside the test itself.
 */

/** Replace the incoming request headers seen by `headers()`. */
export function setRequestHeaders(init: HeadersInit = {}): void {
  nextMockState.requestHeaders = new Headers(init);
}

/**
 * Replace the request cookies seen by `cookies()`. Unless the request headers
 * set an explicit `cookie` header, `headers()` also reports these cookies.
 */
export function setCookies(record: Record<string, string>): void {
  nextMockState.cookies.reset(record);
}

/** The live cookie store, including cookies written by the code under test. */
export function getCookieStore(): MockCookieStore {
  return nextMockState.cookies;
}

/**
 * Assert that `promise` rejects with a Next redirect whose target starts with
 * `pathPrefix`. Returns the full redirect target.
 */
export async function expectRedirect(promise: Promise<unknown>, pathPrefix: string): Promise<string> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  if (!isRedirectError(caught)) {
    throw new Error(`Expected a redirect to "${pathPrefix}…", but ${describeOutcome(caught)}.`);
  }
  const url = getRedirectUrl(caught) ?? "";
  expect(url.startsWith(pathPrefix), `redirect target "${url}" should start with "${pathPrefix}"`).toBe(true);
  return url;
}

/** Assert that `promise` rejects with `notFound()`. */
export async function expectNotFound(promise: Promise<unknown>): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  if (getHttpAccessFallbackStatus(caught) !== 404) {
    throw new Error(`Expected notFound(), but ${describeOutcome(caught)}.`);
  }
}

function describeOutcome(caught: unknown): string {
  if (caught === undefined) return "the promise resolved";
  if (isRedirectError(caught)) return `it redirected to "${getRedirectUrl(caught)}"`;
  if (isHttpAccessFallbackError(caught)) return `it raised HTTP ${getHttpAccessFallbackStatus(caught)}`;
  return `it threw ${caught instanceof Error ? `${caught.name}: ${caught.message}` : String(caught)}`;
}

/** Paths passed to `revalidatePath()` since the last reset, in call order. */
export function getRevalidatedPaths(): string[] {
  return nextMockState.revalidatedPaths.map((entry) => entry.path);
}

/** Full `revalidatePath()` calls (path and type). */
export function getRevalidatePathCalls(): RevalidatedPath[] {
  return [...nextMockState.revalidatedPaths];
}

/** `revalidateTag()` / `updateTag()` calls since the last reset. */
export function getRevalidatedTags(): RevalidatedTag[] {
  return [...nextMockState.revalidatedTags];
}

/** Clear request headers, cookies and recorded cache calls. */
export function resetNextMocks(): void {
  resetNextMockState();
}

export {
  flushAfterTasks,
  getHttpAccessFallbackStatus,
  getRedirectStatus,
  getRedirectUrl,
  isHttpAccessFallbackError,
  isRedirectError,
};
export type { MockCookieStore };
