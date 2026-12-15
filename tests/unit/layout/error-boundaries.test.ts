// What: every error boundary (each error.tsx and global-error.tsx under src/app) rendered to HTML with a sample server error.
// Inputs: the boundary files and an error that carries a digest and an internal message.
// Outputs: assertions only: a retry button, a link home and the support reference show; the error's own message never does; the full-page boundaries keep the policy links.
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// next/font runs only under the Next.js compiler: the global boundary loads the brand fonts.
vi.mock("next/font/google", () => {
  const font = () => ({ className: "font", variable: "--font", style: { fontFamily: "font" } });
  return { IBM_Plex_Mono: font, Instrument_Sans: font, Schibsted_Grotesk: font };
});

const APP = path.join(process.cwd(), "src/app");

function boundaryFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return boundaryFiles(full);
    return entry === "error.tsx" || entry === "global-error.tsx" ? [full] : [];
  });
}

const FILES = boundaryFiles(APP).map((file) => path.relative(process.cwd(), file));
const INTERNAL_MESSAGE = "connect ECONNREFUSED internal-db.forge.example.test:27017";
const DIGEST = "4242424242";

/**
 * The boundaries that replace the whole page with StatusPage, outside every
 * layout with a footer; the area boundaries render inside their layout.
 */
const FULL_PAGE_BOUNDARIES = ["src/app/error.tsx", "src/app/global-error.tsx"];
/** What the compact footer links (§28): pricing, about, contact and the four policy pages. */
const POLICY_HREFS = ["/pricing", "/about", "/terms", "/privacy", "/refund-policy", "/shipping-policy", "/contact"];

/** The hrefs inside the page's "Company and policies" navigation. */
function policyLinks(html: string): string[] {
  const nav = /<nav[^>]*aria-label="Company and policies"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
  return [...nav.matchAll(/href="([^"]*)"/g)].map((match) => match[1] ?? "");
}

type Boundary = ComponentType<{ error: unknown; retry: () => void }>;

describe("error boundaries", () => {
  it("finds the root, global and area boundaries", () => {
    expect(FILES).toEqual(expect.arrayContaining(["src/app/error.tsx", "src/app/global-error.tsx"]));
    expect(FILES.length).toBeGreaterThanOrEqual(10);
  });

  it.each(FILES)("%s offers a retry, a way home and the reference, and hides the error message", async (file) => {
    const loaded = (await import(path.join(process.cwd(), file))) as { default: Boundary };
    const error = Object.assign(new Error(INTERNAL_MESSAGE), { digest: DIGEST });
    const html = renderToStaticMarkup(createElement(loaded.default, { error, retry: () => undefined }));
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>(?:(?!<\/button>)[\s\S])*Try again/);
    expect(html).toContain('href="/"');
    expect(html).toContain(DIGEST);
    expect(html).not.toContain(INTERNAL_MESSAGE);
    expect(html).not.toContain("internal-db");
  });

  it.each(FILES)("%s renders without a reference when the error has no digest", async (file) => {
    const loaded = (await import(path.join(process.cwd(), file))) as { default: Boundary };
    const html = renderToStaticMarkup(createElement(loaded.default, { error: new Error(INTERNAL_MESSAGE), retry: () => undefined }));
    expect(html).not.toContain("Reference");
    expect(html).not.toContain(INTERNAL_MESSAGE);
  });

  it.each(FULL_PAGE_BOUNDARIES)("%s keeps the policy and contact links one click away", async (file) => {
    expect(FILES).toContain(file);
    const loaded = (await import(path.join(process.cwd(), file))) as { default: Boundary };
    const error = Object.assign(new Error(INTERNAL_MESSAGE), { digest: DIGEST });
    const html = renderToStaticMarkup(createElement(loaded.default, { error, retry: () => undefined }));
    expect(policyLinks(html)).toEqual(expect.arrayContaining(POLICY_HREFS));
  });
});
