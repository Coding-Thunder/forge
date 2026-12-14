import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
import { ROBOTS_DISALLOWED_PATHS } from "@/lib/seo";

/** Read APP_URL at request time, not at build time (docs/ARCHITECTURE.md §28). */
export const dynamic = "force-dynamic";

/** /robots.txt: public pages may be crawled; private and member-only areas may not (§18, §24). */
export default function robots(): MetadataRoute.Robots {
  const siteUrl = env().APP_URL;
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: [...ROBOTS_DISALLOWED_PATHS] }],
    sitemap: new URL("/sitemap.xml", siteUrl).toString(),
  };
}
