import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Container } from "@/components/shared/container";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { StatusBadge } from "@/components/shared/status-badge";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString } from "@/server/db/dto";
import { isDevOutboxEnabled } from "@/server/email";
import { EmailOutboxModel } from "@/server/models/email-outbox";

/**
 * One email from the development outbox: its details, the HTML version in a
 * sandboxed frame (no scripts, no navigation), the plain-text version, and
 * its links as ordinary links so verification and reset flows can be
 * followed locally. Not available in production deployments (see
 * `isDevOutboxEnabled`).
 */

export const metadata: Metadata = {
  title: "Email (development outbox)",
  robots: { index: false, follow: false },
};

const DATE_FORMAT = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Asia/Kolkata",
});

const HTML_ENTITIES: Record<string, string> = { "&amp;": "&", "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">" };

/** The http(s) links in an email we rendered ourselves (attribute values are HTML-escaped). */
function extractLinks(html: string): string[] {
  const links = new Set<string>();
  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    const value = (match[1] ?? "").replace(/&amp;|&quot;|&#39;|&lt;|&gt;/g, (entity) => HTML_ENTITIES[entity] ?? entity);
    try {
      const url = new URL(value);
      if (url.protocol === "http:" || url.protocol === "https:") links.add(url.toString());
    } catch {
      // Not an absolute URL: not something to follow from here.
    }
  }
  return [...links];
}

export default async function DevOutboxEmailPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isDevOutboxEnabled()) notFound();
  const { id } = await params;
  if (!isObjectIdString(id)) notFound();

  await connectDB();
  const email = await EmailOutboxModel.findById(id).lean();
  if (!email) notFound();
  const links = extractLinks(email.html);

  return (
    <Container size="lg" className="py-10">
      <PageHeader
        eyebrow="Development only"
        title={email.subject}
        breadcrumbs={[{ label: "Email outbox", href: "/dev/outbox" }, { label: email.subject }]}
        meta={<StatusBadge kind="email" status={email.status} />}
      />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-8">
          <Section title="HTML version">
            {email.html ? (
              <iframe
                title={`HTML version of "${email.subject}"`}
                sandbox=""
                srcDoc={email.html}
                className="h-[36rem] w-full rounded-lg border bg-white"
              />
            ) : (
              <p className="text-muted-foreground">No body was stored for this email{email.skipReason ? " because it was skipped" : ""}.</p>
            )}
          </Section>
          <Section title="Plain-text version">
            {email.text ? (
              <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-4 font-mono text-xs whitespace-pre-wrap">{email.text}</pre>
            ) : (
              <p className="text-muted-foreground">No plain-text body was stored.</p>
            )}
          </Section>
        </div>
        <div className="flex flex-col gap-8">
          <Section title="Details">
            <KeyValueList
              items={[
                { label: "To", value: <span className="font-mono text-xs break-all">{email.to}</span> },
                { label: "Reply to", value: email.replyTo ?? null },
                { label: "Category", value: email.category },
                { label: "Transport", value: email.transport },
                { label: "Created", value: DATE_FORMAT.format(email.createdAt) },
                { label: "Sent", value: email.sentAt ? DATE_FORMAT.format(email.sentAt) : null },
                { label: "Skipped because", value: email.skipReason ?? null },
                { label: "Error", value: email.error ?? null },
              ]}
            />
          </Section>
          <Section title="Links">
            {links.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {links.map((link) => (
                  <li key={link}>
                    <a href={link} className="text-sm break-all text-primary underline-offset-4 hover:underline">
                      {link}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">This email has no links.</p>
            )}
          </Section>
        </div>
      </div>
    </Container>
  );
}
