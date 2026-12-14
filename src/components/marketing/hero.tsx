import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/shared/container";
import { SITE_TAGLINE } from "@/lib/seo";
import type { MarketingLink } from "./ctas";
import { MarketplaceSearch } from "./marketplace-search";

/** One-line value proposition shown under the tagline. */
export const VALUE_PROPOSITION =
  "FORGE is the freelance marketplace where clients post jobs, independent professionals send proposals, and both sides deliver the work through clear contracts and milestones.";

/** The home page hero: tagline, value proposition, calls to action and the marketplace search. */
export function Hero({ links }: { links: MarketingLink[] }) {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden bg-inverse text-inverse-foreground">
      <div aria-hidden className="forge-grid absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_90%)]" />
      <Container className="relative grid gap-10 py-14 md:py-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center lg:gap-14">
        <div className="space-y-6">
          <p className="type-overline text-ember-bright">Freelance marketplace</p>
          <h1 id="hero-title" className="type-display text-inverse-foreground">
            {SITE_TAGLINE}
          </h1>
          <p className="max-w-xl type-body-lg text-inverse-muted">{VALUE_PROPOSITION}</p>
          <div className="flex flex-col gap-2 xs:flex-row xs:flex-wrap">
            {links.map((link, index) => (
              <Button key={link.href} asChild size="xl" variant={index === 0 ? "default" : "inverse"}>
                <Link href={link.href}>{link.label}</Link>
              </Button>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-inverse-border bg-inverse-foreground/[0.04] p-4 sm:p-5">
          <p className="mb-3 type-label text-inverse-muted">What are you looking for?</p>
          <MarketplaceSearch />
          <p className="mt-3 type-caption text-inverse-muted">Searching, applying and hiring are open to members.</p>
        </div>
      </Container>
    </section>
  );
}
