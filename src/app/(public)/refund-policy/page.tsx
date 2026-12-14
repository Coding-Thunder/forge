import type { Metadata } from "next";
import Link from "next/link";
import { LegalDocument, type LegalSection } from "@/components/marketing/legal-document";
import { PolicyContact, priceSentence } from "@/components/marketing/policy-parts";
import { buildMetadata } from "@/lib/seo";
import { getSiteFacts, loadSafely, type SiteFactsDTO } from "@/server/services/public";

export const metadata: Metadata = buildMetadata({
  title: "Refund policy",
  description:
    "How FORGE memberships are cancelled and refunded: prepaid periods, no automatic charges, access until the end of a cancelled period, when refunds are made and how to ask for one.",
  path: "/refund-policy",
});

function sections(facts: SiteFactsDTO | null): LegalSection[] {
  return [
    {
      id: "summary",
      title: "In short",
      body: (
        <ul>
          <li>A membership is a prepaid period. Nothing renews or is charged automatically.</li>
          <li>You can cancel at any time and keep access until the end of the period you paid for.</li>
          <li>
            We refund duplicate charges, payments that did not start a membership and charges made in error. Other requests are
            considered one by one.
          </li>
          <li>A refund ends the membership period it paid for straight away.</li>
        </ul>
      ),
    },
    {
      id: "prepaid",
      title: "Prepaid memberships",
      body: (
        <p>
          Each payment buys 1 or 12 calendar months of membership
          {facts ? `, currently ${priceSentence(facts.pricing)}` : ""}. Nothing renews or is charged automatically: we email you 3 days
          before your membership ends, and you decide whether to renew. Prices are on the <Link href="/pricing">pricing page</Link>.
        </p>
      ),
    },
    {
      id: "cancelling",
      title: "Cancelling",
      body: (
        <p>
          Freelancers cancel on their subscription page and clients on their payments page. Cancelling stops the renewal reminders and
          you keep access until the end of the period you paid for; you can resume before then. Cancelling on its own does not refund
          the current period.
        </p>
      ),
    },
    {
      id: "refunds",
      title: "When we refund",
      body: (
        <>
          <p>We refund a membership payment in full when:</p>
          <ul>
            <li>you were charged twice for the same membership period;</li>
            <li>money left your account but the payment did not start or extend your membership and was not returned to you; or</li>
            <li>you were charged a different amount from the price shown at checkout.</li>
          </ul>
          <p>
            Other requests, for example when a problem on our side kept you from using FORGE, are considered one by one and we explain
            our decision by email.
          </p>
          <p>
            A refunded payment ends the membership period it paid for straight away. Payments made in Razorpay test mode are not real
            charges, so there is nothing to refund.
          </p>
        </>
      ),
    },
    {
      id: "how",
      title: "How to ask for a refund",
      body: (
        <p>
          Use the <Link href="/contact?topic=billing">contact form</Link> with the topic &ldquo;Billing&rdquo;
          {facts?.company.supportEmail ? ` or email ${facts.company.supportEmail}` : ""}. Include the email address of your FORGE
          account, the payment date, the amount and the Razorpay payment reference from your receipt or invoice.
        </p>
      ),
    },
    {
      id: "timeline",
      title: "Timelines",
      body: (
        <p>
          We reply by email. Approved refunds are sent back to the original payment method through Razorpay; banks and card issuers
          usually take 5 to 7 working days to show the money in your account.
        </p>
      ),
    },
    {
      id: "project-payments",
      title: "Payments between clients and freelancers",
      body: (
        <p>
          This policy covers FORGE membership payments only.{" "}
          {facts?.milestonePaymentsMode === "RAZORPAY"
            ? "For a milestone paid through Razorpay, contact us; disputes between a client and a freelancer go through the dispute process on the contract."
            : "Clients pay freelancers directly, so FORGE does not hold or refund those payments; disagreements go through the dispute process on the contract."}{" "}
          See the <Link href="/terms">terms</Link>.
        </p>
      ),
    },
  ];
}

/** Refund policy (public, F1, §24, §28): marked for legal review. */
export default async function RefundPolicyPage() {
  const facts = await loadSafely("refund_policy.site_facts", getSiteFacts);
  const data = facts.ok ? facts.data : null;
  return (
    <LegalDocument
      title="Cancellation and refund policy"
      description="How cancelling a FORGE membership works, when payments are refunded and how to ask for a refund."
      sections={sections(data)}
    >
      <PolicyContact company={data?.company ?? null} />
    </LegalDocument>
  );
}
