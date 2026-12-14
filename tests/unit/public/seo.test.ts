import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import {
  buildMetadata,
  canonicalPath,
  DEFAULT_OG_IMAGE,
  jsonLdScript,
  organizationJsonLd,
  PUBLIC_SITEMAP_PAGES,
  ROBOTS_DISALLOWED_PATHS,
  serializeJsonLd,
  websiteJsonLd,
} from "@/lib/seo";
import { ROUTE_ACCESS, routeAccessFor } from "@/server/access/policy";
import { TEST_APP_URL } from "../../helpers/env";

/** SEO helpers, sitemap and robots (docs/ARCHITECTURE.md §24 "SEO", §18). */

describe("buildMetadata", () => {
  it("sets the title, description, canonical URL, Open Graph and Twitter card", () => {
    const metadata = buildMetadata({ title: "Pricing", description: "Membership prices.", path: "/pricing" });
    expect(metadata.title).toBe("Pricing");
    expect(metadata.description).toBe("Membership prices.");
    expect(metadata.alternates).toEqual({ canonical: "/pricing" });
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "FORGE",
      url: "/pricing",
      title: "Pricing · FORGE",
      description: "Membership prices.",
      images: [{ url: DEFAULT_OG_IMAGE.url, width: 1200, height: 630 }],
    });
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Pricing · FORGE",
      images: [DEFAULT_OG_IMAGE.url],
    });
    expect(metadata.robots).toBeUndefined();
  });

  it("marks member-only pages noindex", () => {
    const metadata = buildMetadata({ title: "Explore", description: "Members only.", path: "/explore", noindex: true });
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it("supports an absolute title for the home page", () => {
    const metadata = buildMetadata({ title: "FORGE · Build. Connect. Earn.", absoluteTitle: true, description: "Home.", path: "/" });
    expect(metadata.title).toEqual({ absolute: "FORGE · Build. Connect. Earn." });
    expect(metadata.openGraph).toMatchObject({ title: "FORGE · Build. Connect. Earn.", url: "/" });
  });

  it("normalises canonical paths", () => {
    expect(canonicalPath("/pricing?plan=annual#faq")).toBe("/pricing");
    expect(canonicalPath("about/")).toBe("/about");
    expect(canonicalPath("/")).toBe("/");
    expect(canonicalPath("")).toBe("/");
  });
});

describe("JSON-LD", () => {
  it("escapes characters that could end the script element", () => {
    const json = serializeJsonLd({ name: "</script><script>alert(1)</script>", note: "a & b > c\u2028" });
    expect(json).not.toContain("<");
    expect(json).not.toContain(">");
    expect(json).not.toContain("&");
    expect(json).not.toContain("\u2028");
    expect(JSON.parse(json)).toEqual({ name: "</script><script>alert(1)</script>", note: "a & b > c\u2028" });
  });

  it("renders a ld+json script element with the escaped content", () => {
    const element = jsonLdScript({ "@type": "Thing", name: "<b>" }, "thing");
    expect(element.type).toBe("script");
    expect(element.key).toBe("thing");
    const props = element.props as { type: string; dangerouslySetInnerHTML: { __html: string } };
    expect(props.type).toBe("application/ld+json");
    expect(props.dangerouslySetInnerHTML.__html).toBe('{"@type":"Thing","name":"\\u003cb\\u003e"}');
  });

  it("describes the organization with only the details that exist", () => {
    const bare = organizationJsonLd({ siteUrl: TEST_APP_URL });
    expect(bare).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "FORGE",
      url: `${TEST_APP_URL}/`,
      slogan: "Build. Connect. Earn.",
    });
    expect(bare).not.toHaveProperty("email");
    expect(bare).not.toHaveProperty("telephone");
    expect(bare).not.toHaveProperty("address");
    expect(bare).not.toHaveProperty("legalName");

    const full = organizationJsonLd({
      siteUrl: TEST_APP_URL,
      legalName: "Forge Works LLP",
      email: "support@forge.test",
      telephone: "+91 80 0000 0000",
      address: "12 Example Road, Pune",
    });
    expect(full).toMatchObject({
      legalName: "Forge Works LLP",
      email: "support@forge.test",
      telephone: "+91 80 0000 0000",
      address: "12 Example Road, Pune",
    });
  });

  it("describes the website without a search action (search is for members)", () => {
    const website = websiteJsonLd({ siteUrl: TEST_APP_URL });
    expect(website).toMatchObject({ "@type": "WebSite", name: "FORGE", url: `${TEST_APP_URL}/` });
    expect(JSON.stringify(website)).not.toContain("SearchAction");
    expect(website).not.toHaveProperty("potentialAction");
  });
});

describe("sitemap", () => {
  const entries = sitemap();

  it("lists absolute URLs on APP_URL", () => {
    expect(entries.length).toBe(PUBLIC_SITEMAP_PAGES.length);
    for (const entry of entries) expect(entry.url.startsWith(`${TEST_APP_URL}/`)).toBe(true);
  });

  it("lists only public pages anyone can open (never the member-only marketplace)", () => {
    for (const entry of entries) {
      const path = new URL(entry.url).pathname;
      const access = routeAccessFor(path);
      expect(access, path).not.toBeNull();
      expect(access?.kind, path).toBe("page");
      expect(access?.audience, path).toBe("anyone");
      expect(access?.membership, path).not.toBe("required");
    }
    const paths = entries.map((entry) => new URL(entry.url).pathname);
    for (const memberOnly of ["/explore", "/jobs", "/freelancers", "/dashboard", "/client/dashboard", "/membership", "/admin"]) {
      expect(paths).not.toContain(memberOnly);
    }
  });

  it("includes the company and policy pages", () => {
    const paths = entries.map((entry) => new URL(entry.url).pathname);
    expect(paths).toEqual(
      expect.arrayContaining(["/", "/pricing", "/categories", "/about", "/contact", "/terms", "/privacy", "/refund-policy", "/shipping-policy"]),
    );
  });
});

describe("robots", () => {
  const result = robots();
  const rules = Array.isArray(result.rules) ? result.rules : [result.rules];
  const disallowed = rules.flatMap((rule) => (Array.isArray(rule.disallow) ? rule.disallow : rule.disallow ? [rule.disallow] : []));

  function isDisallowed(path: string): boolean {
    return disallowed.some((prefix) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`));
  }

  it("allows the public site and points to the sitemap on APP_URL", () => {
    expect(rules[0]).toMatchObject({ userAgent: "*", allow: "/" });
    expect(result.sitemap).toBe(`${TEST_APP_URL}/sitemap.xml`);
  });

  it("disallows the private and member-only areas", () => {
    expect([...disallowed].sort()).toEqual([...ROBOTS_DISALLOWED_PATHS].sort());
    for (const path of ["/dashboard", "/client", "/admin", "/onboarding", "/membership", "/explore", "/jobs", "/freelancers", "/api", "/dev", "/invoices"]) {
      expect(disallowed).toContain(path);
    }
  });

  it("covers every route in the policy that needs an account, and every API route", () => {
    for (const entry of ROUTE_ACCESS) {
      if (entry.kind === "api" || entry.audience !== "anyone") {
        expect(isDisallowed(entry.pattern), `${entry.pattern} should be disallowed`).toBe(true);
      }
    }
  });

  it("never disallows a page that is in the sitemap", () => {
    for (const page of PUBLIC_SITEMAP_PAGES) expect(isDisallowed(page.path), page.path).toBe(false);
  });
});
