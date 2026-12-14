import type { ResponseCookie } from "next/dist/compiled/@edge-runtime/cookies";

/**
 * In-memory stand-ins for `next/headers`, `next/navigation`, `next/cache` and
 * the request-scoped parts of `next/server`, installed for every test file by
 * tests/setup/test-env.ts.
 *
 * - Request headers and cookies live in a resettable store (see
 *   tests/helpers/next.ts). `headers()` and `cookies()` return promises, like
 *   Next 16. When the request headers carry no explicit `cookie` header, one is
 *   built from the cookie store, so code that forwards `await headers()` to
 *   Better Auth sees the cookies a test configured.
 * - `redirect()`, `permanentRedirect()`, `notFound()`, `forbidden()` and
 *   `unauthorized()` throw errors with the exact digests the installed Next.js
 *   uses (`NEXT_REDIRECT;<type>;<url>;<status>;` and
 *   `NEXT_HTTP_ERROR_FALLBACK;<status>`), and `unstable_rethrow()` rethrows
 *   them (also when wrapped as `cause`), so control flow behaves as in Next.
 * - `revalidatePath`, `revalidateTag`, `updateTag` and `refresh` are recorded
 *   no-ops; `unstable_cache` is a passthrough.
 * - `after()` (next/server) runs its task right away and remembers the
 *   promise; `flushAfterTasks()` awaits them. `connection()` resolves.
 */

// Cookies -------------------------------------------------------------------

export type CookieOptions = Partial<Omit<ResponseCookie, "name" | "value">>;

export interface CookieWrite {
  op: "set" | "delete";
  name: string;
  value: string;
  options: CookieOptions;
}

function attributesOf(cookie: Partial<ResponseCookie>): CookieOptions {
  const options: CookieOptions = {};
  for (const [key, value] of Object.entries(cookie)) {
    if (key !== "name" && key !== "value" && value !== undefined) Object.assign(options, { [key]: value });
  }
  return options;
}

/** Mutable cookie store with the read/write API of Next's `cookies()` result. */
export class MockCookieStore {
  readonly #jar = new Map<string, ResponseCookie>();
  readonly #writes: CookieWrite[] = [];

  get size(): number {
    return this.#jar.size;
  }

  get(nameOrCookie: string | { name: string }): ResponseCookie | undefined {
    const cookie = this.#jar.get(typeof nameOrCookie === "string" ? nameOrCookie : nameOrCookie.name);
    return cookie ? { ...cookie } : undefined;
  }

  getAll(nameOrCookie?: string | { name: string }): ResponseCookie[] {
    const all = [...this.#jar.values()].map((cookie) => ({ ...cookie }));
    if (nameOrCookie === undefined) return all;
    const name = typeof nameOrCookie === "string" ? nameOrCookie : nameOrCookie.name;
    return all.filter((cookie) => cookie.name === name);
  }

  has(name: string): boolean {
    return this.#jar.has(name);
  }

  set(name: string, value: string, options?: CookieOptions): this;
  set(cookie: ResponseCookie): this;
  set(nameOrCookie: string | ResponseCookie, value?: string, options?: CookieOptions): this {
    const cookie: ResponseCookie =
      typeof nameOrCookie === "string"
        ? { ...options, name: nameOrCookie, value: value ?? "" }
        : { ...nameOrCookie };
    this.#jar.set(cookie.name, cookie);
    this.#writes.push({ op: "set", name: cookie.name, value: cookie.value, options: attributesOf(cookie) });
    return this;
  }

  delete(name: string): this;
  delete(cookie: Omit<ResponseCookie, "value" | "expires">): this;
  delete(nameOrCookie: string | Omit<ResponseCookie, "value" | "expires">): this {
    const name = typeof nameOrCookie === "string" ? nameOrCookie : nameOrCookie.name;
    this.#jar.delete(name);
    const options = typeof nameOrCookie === "string" ? {} : attributesOf(nameOrCookie);
    this.#writes.push({ op: "delete", name, value: "", options });
    return this;
  }

  clear(): this {
    for (const name of [...this.#jar.keys()]) this.delete(name);
    return this;
  }

  /** The `Cookie` request header these cookies would produce. */
  toString(): string {
    return [...this.#jar.values()].map((cookie) => `${cookie.name}=${encodeURIComponent(cookie.value)}`).join("; ");
  }

  *[Symbol.iterator](): Generator<[string, ResponseCookie]> {
    for (const [name, cookie] of this.#jar) yield [name, { ...cookie }];
  }

  /** Test inspection: every set/delete performed since the last reset. */
  get writes(): readonly CookieWrite[] {
    return [...this.#writes];
  }

  /** Test setup: replace the jar with plain name/value pairs and forget writes. */
  reset(record: Record<string, string> = {}): void {
    this.#jar.clear();
    this.#writes.length = 0;
    for (const [name, value] of Object.entries(record)) this.#jar.set(name, { name, value });
  }
}

// Shared state ----------------------------------------------------------------

export interface RevalidatedPath {
  path: string;
  type?: "layout" | "page";
}

export interface RevalidatedTag {
  kind: "revalidateTag" | "updateTag";
  tag: string;
  profile?: unknown;
}

interface NextMockState {
  requestHeaders: Headers;
  cookies: MockCookieStore;
  revalidatedPaths: RevalidatedPath[];
  revalidatedTags: RevalidatedTag[];
  refreshCount: number;
  afterTasks: Promise<unknown>[];
}

export const nextMockState: NextMockState = {
  requestHeaders: new Headers(),
  cookies: new MockCookieStore(),
  revalidatedPaths: [],
  revalidatedTags: [],
  refreshCount: 0,
  afterTasks: [],
};

export function resetNextMocks(): void {
  nextMockState.requestHeaders = new Headers();
  nextMockState.cookies.reset();
  nextMockState.revalidatedPaths = [];
  nextMockState.revalidatedTags = [];
  nextMockState.refreshCount = 0;
  nextMockState.afterTasks = [];
}

// next/headers ----------------------------------------------------------------

async function headers(): Promise<Headers> {
  const result = new Headers(nextMockState.requestHeaders);
  if (!result.has("cookie") && nextMockState.cookies.size > 0) {
    result.set("cookie", nextMockState.cookies.toString());
  }
  return result;
}

async function cookies(): Promise<MockCookieStore> {
  return nextMockState.cookies;
}

async function draftMode(): Promise<{ isEnabled: boolean; enable(): void; disable(): void }> {
  return { isEnabled: false, enable() {}, disable() {} };
}

export const nextHeadersModule = { headers, cookies, draftMode };

// next/navigation -------------------------------------------------------------

export const REDIRECT_ERROR_CODE = "NEXT_REDIRECT";
export const HTTP_ERROR_FALLBACK_ERROR_CODE = "NEXT_HTTP_ERROR_FALLBACK";

export type RedirectKind = "push" | "replace";
export type NextControlFlowError = Error & { digest: string };

const REDIRECT_STATUS_CODES = new Set([303, 307, 308]);
const HTTP_ACCESS_STATUS_CODES = new Set([401, 403, 404]);

function redirectError(url: string, type: RedirectKind, status: 307 | 308): NextControlFlowError {
  return Object.assign(new Error(REDIRECT_ERROR_CODE), {
    digest: `${REDIRECT_ERROR_CODE};${type};${url};${status};`,
  });
}

function httpAccessError(status: 401 | 403 | 404): NextControlFlowError {
  const digest = `${HTTP_ERROR_FALLBACK_ERROR_CODE};${status}`;
  return Object.assign(new Error(digest), { digest });
}

function readDigest(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("digest" in error)) return null;
  return typeof error.digest === "string" ? error.digest : null;
}

export function isRedirectError(error: unknown): error is NextControlFlowError {
  const digest = readDigest(error);
  if (!digest) return false;
  const parts = digest.split(";");
  const [code, type] = parts;
  const status = Number(parts.at(-2));
  return code === REDIRECT_ERROR_CODE && (type === "push" || type === "replace") && REDIRECT_STATUS_CODES.has(status);
}

export function getRedirectUrl(error: unknown): string | null {
  if (!isRedirectError(error)) return null;
  return error.digest.split(";").slice(2, -2).join(";");
}

export function getRedirectStatus(error: unknown): number | null {
  if (!isRedirectError(error)) return null;
  return Number(error.digest.split(";").at(-2));
}

export function isHttpAccessFallbackError(error: unknown): error is NextControlFlowError {
  const digest = readDigest(error);
  if (!digest) return false;
  const [code, status] = digest.split(";");
  return code === HTTP_ERROR_FALLBACK_ERROR_CODE && HTTP_ACCESS_STATUS_CODES.has(Number(status));
}

export function getHttpAccessFallbackStatus(error: unknown): number | null {
  if (!isHttpAccessFallbackError(error)) return null;
  return Number(error.digest.split(";")[1]);
}

function redirect(url: string, type: RedirectKind = "replace"): never {
  throw redirectError(url, type, 307);
}

function permanentRedirect(url: string, type: RedirectKind = "replace"): never {
  throw redirectError(url, type, 308);
}

function notFound(): never {
  throw httpAccessError(404);
}

function forbidden(): never {
  throw httpAccessError(403);
}

function unauthorized(): never {
  throw httpAccessError(401);
}

function unstable_rethrow(error: unknown): void {
  if (isRedirectError(error) || isHttpAccessFallbackError(error)) throw error;
  if (error instanceof Error && "cause" in error) unstable_rethrow(error.cause);
}

function unstable_isUnrecognizedActionError(): boolean {
  return false;
}

const RedirectType = { push: "push", replace: "replace" } as const;

class ReadonlyURLSearchParams extends URLSearchParams {}

export const nextNavigationModule = {
  redirect,
  permanentRedirect,
  notFound,
  forbidden,
  unauthorized,
  unstable_rethrow,
  unstable_isUnrecognizedActionError,
  RedirectType,
  ReadonlyURLSearchParams,
};

// next/cache ------------------------------------------------------------------

function revalidatePath(path: string, type?: "layout" | "page"): void {
  nextMockState.revalidatedPaths.push(type ? { path, type } : { path });
}

function revalidateTag(tag: string, profile?: unknown): void {
  nextMockState.revalidatedTags.push({ kind: "revalidateTag", tag, profile });
}

function updateTag(tag: string): void {
  nextMockState.revalidatedTags.push({ kind: "updateTag", tag });
}

function refresh(): void {
  nextMockState.refreshCount += 1;
}

function unstable_cache<A extends unknown[], R>(load: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return (...args: A) => load(...args);
}

function unstable_noStore(): void {}

export const nextCacheModule = {
  revalidatePath,
  revalidateTag,
  updateTag,
  refresh,
  unstable_cache,
  unstable_noStore,
};

// next/server (request-scoped helpers only) -------------------------------------

function after(task: Promise<unknown> | (() => unknown)): void {
  const pending = typeof task === "function" ? Promise.resolve().then(task) : Promise.resolve(task);
  // Mark the rejection as handled now; flushAfterTasks() rethrows it.
  pending.catch(() => undefined);
  nextMockState.afterTasks.push(pending);
}

async function connection(): Promise<void> {}

export const nextServerOverrides = { after, connection };

/** Await every task scheduled with `after()` so far (errors are rethrown). */
export async function flushAfterTasks(): Promise<void> {
  while (nextMockState.afterTasks.length > 0) {
    const tasks = nextMockState.afterTasks.splice(0);
    await Promise.all(tasks);
  }
}
