import type { Metadata } from "next";
import Link from "next/link";
import { CompanyDetailsList, hasCompanyDetails } from "@/components/marketing/company-details";
import { ContactForm } from "@/components/marketing/contact-form";
import { Container } from "@/components/shared/container";
import { PageHeader } from "@/components/shared/page-header";
import { buildMetadata } from "@/lib/seo";
import { firstSearchParam } from "@/lib/validation/common";
import { contactTopicFromQuery } from "@/lib/validation/contact";
import { getCompanyDetails, getPublicViewer, loadSafely } from "@/server/services/public";

export const metadata: Metadata = buildMetadata({
  title: "Contact",
  description: "Contact the FORGE team about your account, a membership payment, partnerships or press.",
  path: "/contact",
});

const HELP_LINKS = [
  { href: "/pricing#faq", label: "Membership questions", description: "Prices, renewals and cancelling" },
  { href: "/refund-policy", label: "Cancellation and refund policy", description: "When and how payments are refunded" },
  { href: "/shipping-policy", label: "Shipping and delivery policy", description: "When your membership starts" },
  { href: "/terms", label: "Terms of use", description: "The rules for using FORGE" },
  { href: "/privacy", label: "Privacy policy", description: "What we collect and who can see it" },
] as const;

/**
 * Contact (public, F1): the contact form (stored for the admin team and copied
 * to support when configured) and the business and support details from the
 * platform settings (§28). `?topic=billing` preselects a topic.
 */
export default async function ContactPage({ searchParams }: PageProps<"/contact">) {
  const query = await searchParams;
  const topic = contactTopicFromQuery(firstSearchParam(query.topic));
  const [viewer, company] = await Promise.all([getPublicViewer(), loadSafely("contact.company", getCompanyDetails)]);
  const prefill = viewer && !viewer.supportView ? { name: viewer.fullName, email: viewer.email } : null;

  return (
    <Container size="lg" className="py-8 md:py-12">
      <PageHeader
        title="Contact us"
        description="Questions about FORGE, your account or a payment? Send us a message and we reply by email."
      />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section aria-labelledby="contact-form-title" className="rounded-xl border bg-card p-5 shadow-2xs sm:p-6">
          <h2 id="contact-form-title" className="mb-4 type-title-3 text-foreground">
            Send a message
          </h2>
          <ContactForm defaultName={prefill?.name} defaultEmail={prefill?.email} defaultTopic={topic} />
        </section>
        <div className="space-y-8">
          <section aria-labelledby="contact-details-title" className="space-y-3">
            <h2 id="contact-details-title" className="type-title-4 text-foreground">
              Business and support details
            </h2>
            {company.ok && hasCompanyDetails(company.data) ? (
              <CompanyDetailsList details={company.data} />
            ) : (
              <p className="text-muted-foreground">The contact form is the way to reach the FORGE team.</p>
            )}
          </section>
          <section aria-labelledby="contact-help-title" className="space-y-3">
            <h2 id="contact-help-title" className="type-title-4 text-foreground">
              Before you write
            </h2>
            <ul className="space-y-3">
              {HELP_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="font-medium text-foreground underline-offset-2 hover:underline">
                    {link.label}
                  </Link>
                  <p className="type-caption text-muted-foreground">{link.description}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </Container>
  );
}
