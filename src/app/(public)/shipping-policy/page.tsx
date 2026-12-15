import type { Metadata } from "next";
import Link from "next/link";
import { LegalDocument, type LegalSection } from "@/components/marketing/legal-document";
import { PolicyContact } from "@/components/marketing/policy-parts";
import { buildMetadata } from "@/lib/seo";
import { getSiteFacts, loadSafely, type SiteFactsDTO } from "@/server/services/public";

export const metadata: Metadata = buildMetadata({
  title: "Shipping and delivery policy",
  description:
    "FORGE sells memberships to an online service: nothing is shipped, and your membership starts as soon as the payment is verified.",
  path: "/shipping-policy",
});

function sections(facts: SiteFactsDTO | null): LegalSection[] {
  return [
    {
      id: "digital",
      title: "A digital service",
      body: (
        <p>
          FORGE sells memberships to an online marketplace. There are no physical goods, nothing is shipped and there are no shipping
          charges.
        </p>
      ),
    },
    {
      id: "delivery",
      title: "When your membership starts",
      body: (
        <>
          <p>
            Your membership starts as soon as our server has verified your payment with Razorpay, normally right after checkout
            finishes. You can use the marketplace straight away, signed in to the account you paid from.
          </p>
          <p>
            If the confirmation takes longer, the membership status page you see after checkout checks again for about two minutes and
            updates on its own once Razorpay confirms the payment. After that, &ldquo;Check again&rdquo; on the same page asks Razorpay
            directly. FORGE also receives Razorpay&rsquo;s confirmation on its own, so a confirmed payment starts your membership even
            if you have closed the page.
          </p>
        </>
      ),
    },
    {
      id: "receipts",
      title: "Receipts and invoices",
      body: (
        <p>
          Every payment comes with a receipt by email and an invoice you can open and print from your account: freelancers find it on
          their subscription page and clients on their payments page.
        </p>
      ),
    },
    {
      id: "problems",
      title: "If your membership did not start",
      body: (
        <p>
          If money left your account but your membership is not active after a few minutes, use the{" "}
          <Link href="/contact?topic=billing">contact form</Link> with the topic &ldquo;Billing&rdquo;
          {facts?.company.supportEmail ? ` or email ${facts.company.supportEmail}` : ""}, and include the Razorpay payment reference.
          The <Link href="/refund-policy">refund policy</Link> explains what happens next.
        </p>
      ),
    },
  ];
}

/** Shipping and delivery policy (public, F1, §24, §28): shows the draft notice until the legal pages are reviewed. */
export default async function ShippingPolicyPage() {
  const facts = await loadSafely("shipping_policy.site_facts", getSiteFacts);
  const data = facts.ok ? facts.data : null;
  return (
    <LegalDocument
      title="Shipping and delivery policy"
      description="How and when a FORGE membership is delivered."
      sections={sections(data)}
      reviewed={data?.legalReviewed ?? false}
    >
      <PolicyContact company={data?.company ?? null} />
    </LegalDocument>
  );
}
