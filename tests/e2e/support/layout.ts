// What: layout checks for the responsive specs: horizontal overflow (the document, the app shell's content scroller, elements that stick out of the viewport without a horizontal scroller of their own), the viewport sizes to test, and the loading skeleton (loading.tsx) shown while a page's server answer is still on its way.
// Inputs: a Playwright page that has rendered the page under test; for the loading check, the link to click and the path it opens.
// Outputs: an OverflowReport (empty lists when the page fits) and soft assertions naming the offending elements; the loading check ends on the opened page.
import { expect, type Locator, type Page, type Request, type Route } from "@playwright/test";

export interface OverflowReport {
  viewportWidth: number;
  /** The document and the containers around `main` that can scroll sideways ("<element> scrollWidth > clientWidth"). */
  scrollers: string[];
  /** Visible elements inside `main` (or the page header) that reach past the viewport edge and are not inside a horizontal scroller. */
  offenders: string[];
}

export const VIEWPORTS = [
  { name: "360 px (phone)", width: 360, height: 740 },
  { name: "768 px (tablet)", width: 768, height: 1024 },
  { name: "1440 px (desktop)", width: 1440, height: 900 },
] as const;

export type ViewportSpec = (typeof VIEWPORTS)[number];

/** Measures horizontal overflow in the browser once web fonts are ready (no layout is changed). */
export function horizontalOverflow(page: Page): Promise<OverflowReport> {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const viewportWidth = document.documentElement.clientWidth;
    const describe = (element: Element): string => {
      const id = element.id ? `#${element.id}` : "";
      const role = element.getAttribute("role");
      const label = element.getAttribute("aria-label");
      const text = (element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
      return `<${element.tagName.toLowerCase()}${id}${role ? ` role=${role}` : ""}${label ? ` aria-label="${label}"` : ""}> "${text}"`;
    };
    const scrollsSideways = (element: Element) => element.scrollWidth > element.clientWidth + 1;
    const clipsOrScrolls = (element: Element) => {
      const overflowX = getComputedStyle(element).overflowX;
      return overflowX === "auto" || overflowX === "scroll" || overflowX === "hidden" || overflowX === "clip";
    };

    const scrollers: string[] = [];
    const root = document.scrollingElement ?? document.documentElement;
    if (root.scrollWidth > viewportWidth + 1) scrollers.push(`the document is ${root.scrollWidth} px wide`);
    const main = document.querySelector("main");
    // `main` and the containers around it up to <body> (the app shell scrolls its content column in a container of its own).
    for (let element: Element | null = main; element && element !== document.body; element = element.parentElement) {
      if (clipsOrScrolls(element) && scrollsSideways(element)) {
        scrollers.push(`${describe(element)} scrolls sideways (${element.scrollWidth} px of content in ${element.clientWidth} px)`);
      }
    }

    const offenders: string[] = [];
    const regions = [main, document.querySelector("header")].filter((element): element is HTMLElement => element !== null);
    for (const region of regions) {
      for (const element of Array.from(region.querySelectorAll("*"))) {
        if (offenders.length >= 10) break;
        const rect = element.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) continue; // sr-only text, empty wrappers
        if (rect.right <= viewportWidth + 1 && rect.left >= -1) continue;
        const style = getComputedStyle(element);
        if (style.visibility === "hidden" || style.position === "fixed") continue;
        // Inside its own horizontal scroller (a wide table) or a clipping container that fits the viewport: intended.
        let contained = false;
        for (let parent = element.parentElement; parent && parent !== region.parentElement; parent = parent.parentElement) {
          if (!clipsOrScrolls(parent)) continue;
          const box = parent.getBoundingClientRect();
          if (box.right <= viewportWidth + 1 && box.left >= -1) {
            contained = true;
            break;
          }
        }
        if (!contained) offenders.push(`${describe(element)} spans ${Math.round(rect.left)}..${Math.round(rect.right)} px`);
      }
    }
    return { viewportWidth, scrollers, offenders };
  });
}

/** Soft assertion (the test goes on to the next page or width): nothing on the page scrolls or sticks out sideways. */
export async function expectNoHorizontalOverflow(page: Page, where: string): Promise<void> {
  const report = await horizontalOverflow(page);
  expect.soft([...report.scrollers, ...report.offenders], `${where} at ${report.viewportWidth} px: nothing scrolls or sticks out sideways`).toEqual([]);
}

/**
 * What an App Router request for the RSC payload of `path` is (Next.js 16):
 * "segment" (a segment prefetch, such as the route tree), "boundary" (the
 * prefetch of the route down to its loading boundary), "navigation" (the
 * dynamic answer after a click); null for any other request.
 */
function rscRequestKind(request: Request, path: string): "segment" | "boundary" | "navigation" | null {
  let url: URL;
  try {
    url = new URL(request.url());
  } catch {
    return null;
  }
  if (url.pathname !== path) return null;
  const headers = request.headers();
  if (headers.rsc !== "1") return null;
  if (headers["next-router-segment-prefetch"]) return "segment";
  return headers["next-router-prefetch"] ? "boundary" : "navigation";
}

export interface LoadingCheck {
  /** The page to start on (it shows `link`). */
  from: string;
  /** The `<Link>` to click, on the `from` page. */
  link: (page: Page) => Locator;
  /** The path the link opens (it has a loading.tsx). */
  to: string;
  /** The opened page's main heading. */
  heading: string | RegExp;
  /**
   * What the route's loading.tsx shows: the shared PageSkeleton's status
   * region ("Loading page", the default) or the label of the route's own busy
   * skeleton (for example "Loading your contracts").
   */
  skeleton?: string;
}

/**
 * Loading states: opens `from`, waits until the router has prefetched the
 * linked route's loading boundary (as it has for anyone who looks at the page
 * for a moment), then clicks the link while the server's answer for `to` is
 * held back. The route's skeleton (a busy region: the status "Loading page" or
 * the route's own `skeleton` label) must show at once; when the answer is let
 * through, the page replaces it.
 */
export async function expectLoadingSkeleton(page: Page, check: LoadingCheck): Promise<void> {
  // A blank page first, so that no prefetch of the page shown before can answer the wait below.
  await page.goto("about:blank");
  // Links in view are prefetched once the page is hydrated: the route tree first, then the route down to its loading boundary.
  const boundaryPrefetch = page.waitForResponse((response) => rscRequestKind(response.request(), check.to) === "boundary", { timeout: 20_000 });
  boundaryPrefetch.catch(() => undefined); // awaited below; this only keeps an early failure from going unhandled

  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = 0;
  const matches = (url: URL) => url.pathname === check.to;
  const hold = async (route: Route) => {
    if (rscRequestKind(route.request(), check.to) === "navigation") {
      held += 1;
      await released;
    }
    try {
      await route.continue();
    } catch (error) {
      // Only when the check already failed: the page closed, or the route was removed while the request waited.
      if (!(error instanceof Error) || !/already handled|has been closed/i.test(error.message)) throw error;
    }
  };

  try {
    await page.goto(check.from);
    const link = check.link(page);
    await expect(link).toBeVisible();
    await link.hover();
    const prefetched = await boundaryPrefetch;
    const failure = await prefetched.finished();
    if (failure) throw new Error(`The prefetch of ${check.to} failed: ${failure.message}`);

    await page.route(matches, hold);
    await link.click();
    await expect.poll(() => held, { message: `the navigation request for ${check.to} is held back` }).toBeGreaterThan(0);
    const label = check.skeleton ?? "Loading page";
    const skeleton = page.getByRole("status").filter({ hasText: label }).or(page.getByLabel(label, { exact: true }));
    await expect(skeleton).toBeVisible();
    await expect(skeleton).toHaveAttribute("aria-busy", "true");
    release();
    await page.waitForURL((url) => url.pathname === check.to);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(check.heading);
    await expect(skeleton).toHaveCount(0);
  } finally {
    release();
    await page.unroute(matches, hold);
  }
}
