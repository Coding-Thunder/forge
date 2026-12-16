import type { Metadata } from "next";
import Link from "next/link";
import { limitsText } from "@/components/billing/copy";
import { LegalDocument, type LegalSection } from "@/components/marketing/legal-document";
import { operatorName, PolicyContact, priceSentence } from "@/components/marketing/policy-parts";
import { SAMPLE_CONTENT_ANCHOR } from "@/components/marketplace/sample-copy";
import { buildMetadata } from "@/lib/seo";
import { getSampleDisclosure, getSiteFacts, loadSafely, type SampleShare, type SiteFactsDTO } from "@/server/services/public";

export const metadata: Metadata = buildMetadata({
  title: "Terms of use",
  description: "The terms for using FORGE: accounts and roles, membership, contracts, payments between members, conduct and support access.",
  path: "/terms",
});

function projectPaymentsText(facts: SiteFactsDTO | null) {
  const mode = facts?.milestonePaymentsMode ?? null;
  if (mode === "OFF_PLATFORM") {
    return (
      <>
        <p>
          FORGE does not process payments between clients and freelancers. The client pays the freelancer directly, in a way the two
          of them agree.
        </p>
        <p>
          FORGE keeps a record: the client marks a milestone as paid, optionally with a payment reference, and the freelancer confirms
          that the money arrived. These records help both sides keep track. FORGE does not check them, does not hold the money and
          does not guarantee that anyone is paid.
        </p>
      </>
    );
  }
  if (mode === "RAZORPAY") {
    return (
      <>
        <p>
          Clients can pay approved milestones through Razorpay, and each payment is recorded against its milestone.{" "}
          {facts?.withdrawalsEnabled
            ? "Freelancers request payouts from their earnings page; FORGE staff review and settle each request manually."
            : "Payouts to freelancers are arranged by FORGE staff; contact us about a payout."}
        </p>
        <p>Payments for a contract are separate from membership payments and have their own receipts.</p>
      </>
    );
  }
  return (
    <p>
      Each contract shows how its milestones are paid: directly between client and freelancer, with a record kept on FORGE, or through
      Razorpay.
    </p>
  );
}

/**
 * The sample-content terms (§17): the facts of /about#sample-content, stated
 * as terms. "Most" or "Some" follows the data (`getSampleDisclosure`).
 */
function sampleContentSection(share: SampleShare): LegalSection {
  return {
    id: "sample-content",
    title: "Sample content",
    body: (
      <>
        <p>
          {share === "most" ? "Most" : "Some"} of the profiles, jobs and activity on FORGE are samples that FORGE generated to show how
          the marketplace works. Each sample is marked &ldquo;Sample&rdquo;.
        </p>
        <ul>
          <li>Samples are not offers of work or services, and sample profiles and companies are not real people or businesses.</li>
          <li>
            Members can browse samples but cannot apply to, hire, message, invite, save, review or pay them. Nothing on a sample can be
            accepted, bought or relied on, including its ratings, reviews and completed work.
          </li>
          <li>FORGE may remove samples at any time.</li>
        </ul>
        <p>
          <Link href={`/about#${SAMPLE_CONTENT_ANCHOR}`}>How sample content works</Link>.
        </p>
      </>
    ),
  };
}

/** The sections in order; the sample-content section only while the sample disclosures are on (`sample` not null, §17). */
function sections(facts: SiteFactsDTO | null, sample: SampleShare | null): LegalSection[] {
  const operator = operatorName(facts?.company ?? null);
  const limits = facts ? limitsText(facts.pricing.limits) : null;
  return [
    {
      id: "about",
      title: "About these terms",
      body: (
        <>
          <p>
            These terms apply to everyone who uses FORGE{operator ? `, which is operated by ${operator}` : ""} (&ldquo;FORGE&rdquo;,
            &ldquo;we&rdquo;, &ldquo;us&rdquo;). By creating an account or using the marketplace you agree to them, together with the{" "}
            <Link href="/privacy">privacy policy</Link>, the <Link href="/refund-policy">cancellation and refund policy</Link> and the{" "}
            <Link href="/shipping-policy">shipping and delivery policy</Link>.
          </p>
          <p>
            We may update these terms as FORGE changes. When a change affects you, we will say so on the site before it takes effect.
          </p>
        </>
      ),
    },
    {
      id: "accounts",
      title: "Accounts and roles",
      body: (
        <ul>
          <li>You need an account to use the marketplace. Give accurate information and keep it up to date.</li>
          <li>
            Each account has one role, chosen during setup: a <strong>client</strong> posts jobs and hires, a{" "}
            <strong>freelancer</strong> sends proposals and does the work. FORGE staff accounts run the marketplace; they are not
            members and cannot use it as clients or freelancers.
          </li>
          <li>
            Confirm your email address before you pay for a membership, post jobs, send proposals or message other members, so that
            receipts and messages reach you.
          </li>
          <li>
            Keep your password to yourself and tell us straight away if you think someone else has used your account. Do not share an
            account, and do not create accounts to get around a suspension or a limit.
          </li>
        </ul>
      ),
    },
    {
      id: "membership",
      title: "Membership",
      body: (
        <>
          <p>
            Using the marketplace takes a FORGE membership: opening jobs and freelancer profiles, sending proposals, hiring, messaging
            and working on contracts.{" "}
            {facts
              ? `The price is currently ${priceSentence(facts.pricing)}, as shown on the pricing page.`
              : "Current prices are shown on the pricing page."}
          </p>
          <ul>
            <li>
              A membership is a prepaid period of 1 or 12 calendar months. Nothing renews or is charged automatically; we email you a
              reminder 3 days before your membership ends.
            </li>
            <li>
              You can cancel at any time. Cancelling stops the reminders and you keep access until the end of the period you paid for.
              Refunds follow the <Link href="/refund-policy">refund policy</Link>: a full refund removes the period that payment paid
              for (complimentary time is kept), and a partial refund leaves the membership as it is.
            </li>
            <li>
              FORGE can end a membership before its period ends, for example when it suspends an account for breaking these terms.
              Access then ends at once and the unused time is not refunded automatically; you can ask for a refund under the refund
              policy.
            </li>
            <li>
              One checkout is open at a time. A payment that still goes through for a checkout you replaced, or one that expired, is
              recorded and adds the period you paid for at the price you paid; it is reviewed by our team, and you can ask for a refund
              if you did not mean to pay twice.
            </li>
            <li>
              Payments are processed by Razorpay. A membership starts only after our server has verified the payment, and every
              payment comes with an emailed receipt and an invoice in your account.
            </li>
            {limits ? (
              <li>
                Membership limits: freelancers can {limits.proposals.charAt(0).toLowerCase() + limits.proposals.slice(1)} (calendar
                months in India Standard Time); clients can {limits.openJobs.charAt(0).toLowerCase() + limits.openJobs.slice(1)}.
              </li>
            ) : null}
            <li>
              Without a membership you can still sign in, set up your profile and portfolio, and manage your settings, notifications
              and billing.
            </li>
          </ul>
        </>
      ),
    },
    ...(sample ? [sampleContentSection(sample)] : []),
    {
      id: "work",
      title: "Jobs, proposals and contracts",
      body: (
        <ul>
          <li>
            Clients are responsible for their job posts: real work, an honest budget and lawful tasks. Freelancers are responsible for
            their proposals and for the work they deliver.
          </li>
          <li>
            When a client hires a freelancer, the contract is between the two of them. FORGE provides the tools and keeps the record,
            but it is not a party to the contract and does not employ freelancers.
          </li>
          <li>
            Contracts are split into milestones. The freelancer submits each milestone; the client approves it or asks for changes.
          </li>
          <li>
            If something goes wrong, either side can open a dispute on the contract. FORGE staff review the contract record and what
            both sides provide, and record a decision. FORGE cannot recover money paid outside FORGE.
          </li>
        </ul>
      ),
    },
    {
      id: "project-payments",
      title: "Payments between clients and freelancers",
      body: (
        <>
          {projectPaymentsText(facts)}
          <p>
            <strong>FORGE does not offer escrow, payment protection or guaranteed payouts.</strong>
          </p>
        </>
      ),
    },
    {
      id: "conduct",
      title: "Messages and conduct",
      body: (
        <ul>
          <li>
            Messages are for work on FORGE. Do not send spam, scams, abuse, or anything you do not have the right to share, and never
            ask anyone for passwords or card details.
          </li>
          <li>
            Report jobs, proposals, messages, reviews or accounts that break these terms. FORGE staff review reports and can remove
            content and suspend accounts.
          </li>
          <li>Do not try to get around membership, limits, moderation or security, or interfere with how FORGE works.</li>
          <li>Reviews must describe your own experience of the work, honestly.</li>
        </ul>
      ),
    },
    {
      id: "support-access",
      title: "Support access to your account",
      body: (
        <p>
          To help with a support question, FORGE staff can open a read-only view of a client or freelancer account. They must record a
          reason, the view cannot change anything, it expires after 30 minutes, and opening and closing it are recorded in an audit
          log. Message content is visible in a support view only to Super Admins, and each conversation they open is logged.
        </p>
      ),
    },
    {
      id: "content",
      title: "Your content",
      body: (
        <p>
          You keep ownership of what you post on FORGE: your profile, portfolio, job posts, proposals, messages and delivered work. You
          give FORGE permission to store it and to show it to the people who can see it under these terms, only to run the
          marketplace. Only post content you have the right to share.
        </p>
      ),
    },
    {
      id: "ending",
      title: "Suspension and closing your account",
      body: (
        <ul>
          <li>
            FORGE can suspend an account that breaks these terms. Staff actions on accounts are recorded in an audit log.
          </li>
          <li>
            You can deactivate your account in your settings, except while a contract is waiting for acceptance, active or in dispute.
            Deactivating closes your open jobs, withdraws your open proposals, declines pending invitations and signs you out
            everywhere. To reactivate it, contact us.
          </li>
          <li>
            Records that other people rely on, such as contracts, reviews, messages, payments and invoices, are kept after an account
            is deactivated. The <Link href="/privacy">privacy policy</Link> explains what is kept and why.
          </li>
        </ul>
      ),
    },
    {
      id: "liability",
      title: "Availability and liability",
      body: (
        <p>
          We work to keep FORGE available and accurate, but we cannot promise that it will always be, or that you will find work or
          the right freelancer. As far as the law allows, FORGE is not responsible for the work agreed between members, for payments
          made outside FORGE, or for losses caused by interruptions to the service.
        </p>
      ),
    },
  ];
}

/** Terms (public, F1): how FORGE actually works; shows the draft notice until the legal pages are reviewed (§28). */
export default async function TermsPage() {
  const [facts, sample] = await Promise.all([
    loadSafely("terms.site_facts", getSiteFacts),
    loadSafely("terms.sample_disclosure", getSampleDisclosure),
  ]);
  const data = facts.ok ? facts.data : null;
  return (
    <LegalDocument
      title="Terms of use"
      description="The rules for using FORGE as a client or a freelancer, written to match how the platform works today."
      sections={sections(data, sample.ok ? sample.data : null)}
      reviewed={data?.legalReviewed ?? false}
    >
      <PolicyContact company={data?.company ?? null} />
    </LegalDocument>
  );
}
