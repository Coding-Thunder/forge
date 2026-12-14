import type { Metadata, MetadataRoute } from "next";
import { createElement, type ReactElement } from "react";

/**
 * SEO helpers (F1, docs/ARCHITECTURE.md §24 "SEO"). Isomorphic and free of
 * environment access: URLs stay relative and resolve against `metadataBase`
 * (APP_URL, set by the root layout); callers that need absolute URLs pass the
 * site URL in.
 *
 *   export const metadata = buildMetadata({ title: "Pricing", description: "…", path: "/pricing" });
 */

export const SITE_NAME = "FORGE";
export const SITE_TAGLINE = "Build. Connect. Earn.";
export const SITE_DESCRIPTION =
  "FORGE is a freelance marketplace: clients post jobs, independent professionals send proposals, and both sides work through contracts and milestones.";

/** The site-wide Open Graph image (src/app/opengraph-image.tsx). */
export const DEFAULT_OG_IMAGE = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  alt: `${SITE_NAME}: ${SITE_TAGLINE}`,
} as const;

/** The root layout's title template: "%s · FORGE". */
const TITLE_SUFFIX = ` · ${SITE_NAME}`;

export interface PageSeoInput {
  /** The page title; the root layout's template adds " · FORGE". */
  title: string;
  description: string;
  /** The page's path ("/pricing"): the canonical URL and og:url. Query strings and fragments are dropped. */
  path: string;
  /** Member-only and private pages: keep them out of search results. */
  noindex?: boolean;
  /** Use `title` as the whole title, without the " · FORGE" suffix (the home page). */
  absoluteTitle?: boolean;
}

/** A path for canonical URLs: leading slash, no query string or fragment, no trailing slash (except "/"). */
export function canonicalPath(path: string): string {
  const bare = (path.split(/[?#]/)[0] ?? "").trim();
  const withSlash = bare.startsWith("/") ? bare : `/${bare}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, "") || "/" : withSlash;
}

/**
 * Page metadata with title, description, canonical URL, Open Graph and
 * Twitter card. The Open Graph image is set explicitly, because a page that
 * defines `openGraph` without `images` would lose the inherited site image.
 */
export function buildMetadata(input: PageSeoInput): Metadata {
  const path = canonicalPath(input.path);
  const fullTitle = input.absoluteTitle ? input.title : `${input.title}${TITLE_SUFFIX}`;
  return {
    title: input.absoluteTitle ? { absolute: input.title } : input.title,
    description: input.description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "en_IN",
      url: path,
      title: fullTitle,
      description: input.description,
      images: [{ ...DEFAULT_OG_IMAGE }],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description: input.description,
      images: [DEFAULT_OG_IMAGE.url],
    },
    ...(input.noindex ? { robots: { index: false, follow: false } } : {}),
  };
}

// JSON-LD ----------------------------------------------------------------------

export type JsonLdValue = string | number | boolean | null | JsonLdValue[] | { [key: string]: JsonLdValue };
export type JsonLdObject = { [key: string]: JsonLdValue };

/**
 * JSON for a `<script type="application/ld+json">`. `<`, `>` and `&` are
 * escaped as <, > and & (still valid JSON), so no value can
 * close the script element; U+2028 and U+2029 are escaped too.
 */
export function serializeJsonLd(data: JsonLdObject | JsonLdObject[]): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * A JSON-LD script element. The only sanctioned use of
 * `dangerouslySetInnerHTML` (docs/ARCHITECTURE.md §16): the content is
 * serialized and escaped by `serializeJsonLd`.
 */
export function jsonLdScript(data: JsonLdObject | JsonLdObject[], key?: string): ReactElement {
  return createElement("script", {
    key,
    type: "application/ld+json",
    dangerouslySetInnerHTML: { __html: serializeJsonLd(data) },
  });
}

export interface OrganizationJsonLdInput {
  /** Absolute site URL (APP_URL). */
  siteUrl: string;
  /** Legal details exactly as entered in the platform settings; omitted when missing. */
  legalName?: string | null;
  email?: string | null;
  telephone?: string | null;
  address?: string | null;
}

function absolute(path: string, siteUrl: string): string {
  return new URL(path, siteUrl).toString();
}

/** schema.org Organization for the home page (only details that exist; nothing invented). */
export function organizationJsonLd(input: OrganizationJsonLdInput): JsonLdObject {
  const data: JsonLdObject = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: absolute("/", input.siteUrl),
    logo: absolute("/icon.svg", input.siteUrl),
    slogan: SITE_TAGLINE,
    description: SITE_DESCRIPTION,
  };
  if (input.legalName) data.legalName = input.legalName;
  if (input.email) data.email = input.email;
  if (input.telephone) data.telephone = input.telephone;
  if (input.address) data.address = input.address;
  return data;
}

/** schema.org WebSite for the home page. No SearchAction: search is for members only (§18). */
export function websiteJsonLd(input: { siteUrl: string }): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: absolute("/", input.siteUrl),
    description: SITE_DESCRIPTION,
    inLanguage: "en-IN",
  };
}

// Sitemap and robots -----------------------------------------------------------

export interface SitemapPage {
  path: string;
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;
  priority: number;
}

/**
 * The pages `sitemap.ts` lists: the public pages anyone can open (§18). The
 * marketplace is for members only and `noindex`, so it is never listed.
 */
export const PUBLIC_SITEMAP_PAGES: readonly SitemapPage[] = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/pricing", changeFrequency: "monthly", priority: 0.9 },
  { path: "/categories", changeFrequency: "weekly", priority: 0.8 },
  { path: "/about", changeFrequency: "monthly", priority: 0.7 },
  { path: "/contact", changeFrequency: "yearly", priority: 0.5 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/refund-policy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/shipping-policy", changeFrequency: "yearly", priority: 0.3 },
];

/** Private and member-only areas `robots.ts` disallows (each also covers everything below it). */
export const ROBOTS_DISALLOWED_PATHS: readonly string[] = [
  "/dashboard",
  "/client",
  "/admin",
  "/onboarding",
  "/membership",
  "/explore",
  "/jobs",
  "/freelancers",
  "/invoices",
  "/api",
  "/dev",
];
