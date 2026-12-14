import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
import { PUBLIC_SITEMAP_PAGES } from "@/lib/seo";

/** Read APP_URL at request time, not at build time (docs/ARCHITECTURE.md §28). */
export const dynamic = "force-dynamic";

/** /sitemap.xml: the public pages only; the member-only marketplace is `noindex` and never listed (§18, §24). */
export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = env().APP_URL;
  return PUBLIC_SITEMAP_PAGES.map((page) => ({
    url: new URL(page.path, siteUrl).toString(),
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
