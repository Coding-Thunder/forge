import type { Metadata } from "next";
import Link from "next/link";
import { LegalDocument, type LegalSection } from "@/components/marketing/legal-document";
import { operatorName, PolicyContact } from "@/components/marketing/policy-parts";
import { buildMetadata } from "@/lib/seo";
import { getSiteFacts, loadSafely, type SiteFactsDTO } from "@/server/services/public";

export const metadata: Metadata = buildMetadata({
  title: "Privacy",
  description:
    "What FORGE collects, how it is used, who can see what, how support access and payments work, which cookies are set, and the choices you have.",
  path: "/privacy",
});

function sections(facts: SiteFactsDTO | null): LegalSection[] {
  const operator = operatorName(facts?.company ?? null);
  const all: LegalSection[] = [
    {
      id: "scope",
      title: "Who we are and what this covers",
      body: (
        <p>
          This policy explains how FORGE{operator ? `, operated by ${operator},` : ""} handles personal data on the FORGE website and
          marketplace: what we collect, why, who can see it and how long we keep it. It describes how FORGE works today.
        </p>
      ),
    },
    {
      id: "collect",
      title: "What we collect",
      body: (
        <ul>
          <li>
            <strong>Account:</strong> your name, email address, username, role, whether your email address is confirmed, and your
            password, which our sign-in system stores only in hashed form.
          </li>
          <li>
            <strong>Profile:</strong> what you add to it. For freelancers: headline, bio, skills, hourly rate, experience, languages,
            education, certifications, links, city and country, profile photo and portfolio. For clients: company name and size,
            industry, website, description, location, logo and hiring preferences.
          </li>
          <li>
            <strong>Marketplace activity:</strong> jobs, proposals, invitations, saved jobs, contracts, milestones, submitted work and
            files, reviews, disputes and reports, and when you were last active.
          </li>
          <li>
            <strong>Messages:</strong> the messages and attachments you send to other members.
          </li>
          <li>
            <strong>Membership payments:</strong> your plan, amounts, payment status, Razorpay order and payment references, receipts
            and invoices. Card numbers, UPI PINs and bank passwords go to Razorpay, never to FORGE.
          </li>
          <li>
            <strong>Contact form:</strong> your name, email address, topic and message, the IP address it came from, and your account
            if you were signed in.
          </li>
          <li>
            <strong>Security records:</strong> the IP address and browser of each sign-in session, IP addresses to limit repeated
            attempts and prevent abuse, a record of the emails we send you, and an audit log of important actions, such as staff
            actions on accounts and support views, with the IP address and browser they came from.
          </li>
          {facts?.milestonePaymentsMode === "RAZORPAY" ? (
            <li>
              <strong>Payouts:</strong> when a freelancer requests a withdrawal, the payout details they enter (such as a UPI ID or bank
              account). They are stored encrypted and shown only in masked form, except to the FORGE staff who process the payout.
            </li>
          ) : null}
        </ul>
      ),
    },
    {
      id: "use",
      title: "How we use it",
      body: (
        <>
          <ul>
            <li>To run the marketplace: show profiles and jobs to members, deliver messages and keep contracts and their records.</li>
            <li>To run memberships: verify payments with Razorpay, issue receipts and invoices, and send renewal reminders.</li>
            <li>To keep FORGE safe: limit repeated attempts, moderate content, handle reports and disputes, and keep audit logs.</li>
            <li>To answer your questions and support requests.</li>
          </ul>
          <p>
            <strong>We do not sell personal data and we do not use it for advertising.</strong>
          </p>
        </>
      ),
    },
    {
      id: "visibility",
      title: "Who can see what",
      body: (
        <ul>
          <li>
            Freelancer profiles, client profiles and open jobs are shown to signed-in members. A freelancer profile set to private is
            left out of the freelancer directory.
          </li>
          <li>
            The FORGE home page previews a few recent open jobs and public freelancer profiles to everyone, signed in or not. A job
            card shows its title, the start of its description, budget, skills and proposal count, with the client&rsquo;s display name,
            country and rating. A freelancer card shows the name, photo, headline, hourly rate, skills, country, availability, rating
            and completed jobs. Private freelancer profiles never appear there.
          </li>
          <li>
            A proposal is seen by the freelancer who sent it and by the client of the job. A contract, its milestones and delivered
            work are seen by its client and freelancer. Messages are seen by the two people in the conversation.
          </li>
          <li>
            Profile photos, company logos and portfolio images are stored as public files: anyone with their link can open them. Other
            files, such as attachments, delivered work and dispute evidence, are private and shown only to the people involved and to
            FORGE staff.
          </li>
          <li>
            FORGE staff can see account details and marketplace records to run the service, handle reports and resolve disputes.
            Message content is shown only to Super Admins, as described below.
          </li>
        </ul>
      ),
    },
    {
      id: "support-access",
      title: "Support access",
      body: (
        <p>
          To help with a support question, FORGE staff can open a read-only view of a client or freelancer account. They must record a
          reason, the view cannot change anything and it expires after 30 minutes. Each support session is recorded with the staff
          member&rsquo;s IP address and browser, and opening and closing it are written to an audit log. Message content is visible
          in a support view only to Super Admins, and each conversation they open is recorded. Reported messages are likewise shown in
          full only to Super Admins.
        </p>
      ),
    },
    {
      id: "payments",
      title: "Payments",
      body: (
        <p>
          Membership payments are processed by Razorpay, which handles your payment details under its own privacy policy. FORGE
          receives the payment reference, amount and status, verifies them on its server and keeps them with your invoice.{" "}
          {facts?.milestonePaymentsMode === "RAZORPAY"
            ? "Milestone payments between clients and freelancers also go through Razorpay and are recorded against the milestone."
            : "Payments between clients and freelancers are arranged by them directly; FORGE only keeps the record they enter."}
        </p>
      ),
    },
    {
      id: "emails",
      title: "Emails we send",
      body: (
        <p>
          We send account and service emails: confirming your email address, resetting your password, notifications about your
          jobs, proposals, contracts and messages, receipts and invoices, membership reminders, and replies to your messages. You can
          turn optional notification emails off in your settings.
        </p>
      ),
    },
    {
      id: "sample-data",
      title: "Sample data",
      body: (
        <p>
          Sample profiles, jobs and activity in the marketplace are generated. They do not describe real people, and sample accounts
          use email addresses that cannot receive mail. <Link href="/about#demo-data">How sample data works</Link>.
        </p>
      ),
    },
    {
      id: "providers",
      title: "Service providers",
      body: (
        <p>
          FORGE uses Razorpay for payments, an email delivery service to send email, and hosting and file storage providers to run the
          site. They process personal data only to provide their service to FORGE.
        </p>
      ),
    },
    {
      id: "cookies",
      title: "Cookies",
      body: (
        <>
          <ul>
            <li>
              <strong>Sign-in cookies</strong> keep you signed in for up to 7 days, renewed while you use FORGE, and are removed when
              you sign out.
            </li>
            {facts?.demoMode ? (
              <li>
                <strong>A sample-data notice cookie</strong> remembers that you closed the notice, until you close your browser.
              </li>
            ) : null}
            <li>
              <strong>A sidebar cookie</strong> remembers whether you collapsed the side menu of your dashboard, for 7 days.
            </li>
            <li>
              <strong>A support-view cookie</strong> is set only for FORGE staff while they use a support view, for up to 30 minutes.
            </li>
          </ul>
          <p>FORGE does not set advertising or analytics cookies.</p>
        </>
      ),
    },
    {
      id: "retention",
      title: "How long we keep data",
      body: (
        <ul>
          <li>Account and profile data are kept while your account exists.</li>
          <li>
            When you deactivate your account, records that other people or the law rely on are kept: contracts, reviews, messages,
            payments and invoices.
          </li>
          <li>Payment records and invoices are kept for as long as tax and accounting rules require.</li>
          <li>Contact form messages are kept so FORGE can follow up on them, including after they are marked as handled.</li>
          <li>Records used to limit repeated attempts expire automatically after their time window.</li>
          <li>Audit log entries are kept to show who did what on FORGE.</li>
        </ul>
      ),
    },
    {
      id: "choices",
      title: "Your choices",
      body: (
        <ul>
          <li>You can update your profile, account details and notification emails in your settings at any time.</li>
          <li>You can deactivate your account in your settings, except while a contract is pending, active or in dispute.</li>
          <li>
            To ask for a copy of your data, a correction, or deletion of data we do not need to keep, write to us through the{" "}
            <Link href="/contact">contact page</Link>.
          </li>
        </ul>
      ),
    },
    {
      id: "security",
      title: "Security",
      body: (
        <p>
          Passwords are stored only in hashed form, sign-in cookies cannot be read by scripts on the page, repeated attempts are
          limited, private files are checked against who is asking before they are served, and payments are verified on our server.
          No system is perfectly secure: if you find a problem, please tell us through the contact page.
        </p>
      ),
    },
    {
      id: "children",
      title: "Children",
      body: <p>FORGE is a marketplace for professional work and is not meant for children.</p>,
    },
    {
      id: "changes",
      title: "Changes to this policy",
      body: <p>When we change how FORGE handles personal data, we will update this page and say so on the site before the change applies.</p>,
    },
  ];
  // §17: the sample-data section shows only while demo data is disclosed (demo mode on and demo data present).
  return facts?.demoMode ? all : all.filter((section) => section.id !== "sample-data");
}

/** Privacy (public, F1): FORGE's actual data handling; shows the draft notice until the legal pages are reviewed (§28). */
export default async function PrivacyPage() {
  const facts = await loadSafely("privacy.site_facts", getSiteFacts);
  const data = facts.ok ? facts.data : null;
  return (
    <LegalDocument
      title="Privacy policy"
      description="What FORGE collects, why, who can see it, and the choices you have."
      sections={sections(data)}
      reviewed={data?.legalReviewed ?? false}
    >
      <PolicyContact company={data?.company ?? null} />
    </LegalDocument>
  );
}
