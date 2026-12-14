import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

/**
 * Every loading.tsx renders a named busy region (the shared LoadingRegion):
 * role="status" with an aria-label and aria-busy="true", and status regions
 * never nest.
 */

const APP = path.join(process.cwd(), "src/app");

function loadingFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return loadingFiles(full);
    return entry === "loading.tsx" ? [full] : [];
  });
}

const FILES = loadingFiles(APP).map((file) => path.relative(process.cwd(), file));

interface Region {
  label: string | null;
  busy: boolean;
  depth: number;
}

/** The status regions in the markup with how many other status regions enclose each one. */
function statusRegions(html: string): Region[] {
  const regions: Region[] = [];
  const stack: boolean[] = [];
  for (const match of html.matchAll(/<(\/?)(div|span|section|aside|main|ul|li|p|nav)\b([^>]*)>/g)) {
    const closing = match[1] === "/";
    const attrs = match[3] ?? "";
    if (closing) {
      stack.pop();
      continue;
    }
    const isStatus = /\brole="status"/.test(attrs);
    if (isStatus) {
      regions.push({
        label: /\baria-label="([^"]*)"/.exec(attrs)?.[1] ?? null,
        busy: /\baria-busy="true"/.test(attrs),
        depth: stack.filter(Boolean).length,
      });
    }
    if (!attrs.trimEnd().endsWith("/")) stack.push(isStatus);
  }
  return regions;
}

describe("loading states", () => {
  it("finds the loading files", () => {
    expect(FILES.length).toBeGreaterThan(60);
  });

  it.each(FILES)("%s shows a named, busy status region and never nests one", async (file) => {
    const loaded = (await import(path.join(process.cwd(), file))) as { default: ComponentType };
    const html = renderToStaticMarkup(createElement(loaded.default));
    const regions = statusRegions(html);
    expect(regions.length).toBeGreaterThan(0);
    for (const region of regions) {
      expect(region.label, "every status region has an accessible name").toMatch(/^Loading/);
      expect(region.busy).toBe(true);
      expect(region.depth, "status regions never nest").toBe(0);
    }
  });
});
