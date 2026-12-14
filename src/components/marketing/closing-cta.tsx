import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/shared/container";
import type { MarketingLink } from "./ctas";

/** The closing call to action of a marketing page. */
export function ClosingCta({ title, description, links }: { title: string; description: string; links: MarketingLink[] }) {
  return (
    <section aria-labelledby="closing-cta-title" className="py-12 md:py-16">
      <Container>
        <div className="relative overflow-hidden rounded-2xl bg-inverse px-6 py-10 text-inverse-foreground sm:px-10 md:py-12">
          <div aria-hidden className="forge-grid absolute inset-0 [mask-image:linear-gradient(to_right,black,transparent_80%)]" />
          <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="max-w-xl space-y-2">
              <h2 id="closing-cta-title" className="type-title-1 text-inverse-foreground">
                {title}
              </h2>
              <p className="type-body-lg text-inverse-muted">{description}</p>
            </div>
            <div className="flex flex-col gap-2 xs:flex-row xs:flex-wrap">
              {links.map((link, index) => (
                <Button key={link.href} asChild size="xl" variant={index === 0 ? "default" : "inverse"}>
                  <Link href={link.href}>{link.label}</Link>
                </Button>
              ))}
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
