import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { InboxIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Container } from "@/components/shared/container";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { connectDB } from "@/server/db/connect";
import { isDevOutboxEnabled } from "@/server/email";
import { EmailOutboxModel } from "@/server/models/email-outbox";

/**
 * Development email outbox: every email FORGE tried to send, newest first.
 * With EMAIL_TRANSPORT=outbox nothing leaves the machine and the full message
 * is kept here, so sign-up and password-reset links can be followed locally.
 * Not available in production deployments (see `isDevOutboxEnabled`).
 */

export const metadata: Metadata = {
  title: "Email outbox (development)",
  robots: { index: false, follow: false },
};

const LIST_LIMIT = 100;

const DATE_FORMAT = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Asia/Kolkata",
});

export default async function DevOutboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isDevOutboxEnabled()) notFound();
  const params = await searchParams;
  const to = typeof params.to === "string" ? params.to.trim().toLowerCase().slice(0, 254) : "";

  await connectDB();
  const emails = await EmailOutboxModel.find(to ? { to } : {})
    .select({ to: 1, subject: 1, category: 1, status: 1, transport: 1, skipReason: 1, createdAt: 1 })
    .sort({ createdAt: -1, _id: -1 })
    .limit(LIST_LIMIT)
    .lean();

  return (
    <Container size="lg" className="py-10">
      <PageHeader
        eyebrow="Development only"
        title="Email outbox"
        description={`Every email FORGE tried to send, newest first (up to ${LIST_LIMIT}). Open one to read it and follow its links.`}
      />
      <form method="get" className="mb-6 flex max-w-xl gap-2" role="search">
        <label htmlFor="outbox-to" className="sr-only">
          Recipient email
        </label>
        <Input id="outbox-to" name="to" type="email" placeholder="Filter by recipient email" defaultValue={to} />
        <Button type="submit" variant="outline">
          Filter
        </Button>
        {to ? (
          <Button asChild variant="ghost">
            <Link href="/dev/outbox">Clear</Link>
          </Button>
        ) : null}
      </form>

      {emails.length === 0 ? (
        <EmptyState
          icon={InboxIcon}
          title={to ? "No emails to this address" : "No emails yet"}
          description="Sign up, request a password reset or trigger a notification and the email appears here."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Sent to</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {emails.map((email) => (
                <TableRow key={email._id.toHexString()}>
                  <TableCell className="font-mono text-xs">{email.to}</TableCell>
                  <TableCell>
                    <Link href={`/dev/outbox/${email._id.toHexString()}`} className="font-medium underline-offset-4 hover:underline">
                      {email.subject}
                    </Link>
                    {email.skipReason ? <span className="block type-caption text-muted-foreground">Skipped: {email.skipReason}</span> : null}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{email.category}</TableCell>
                  <TableCell>
                    <StatusBadge kind="email" status={email.status} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{DATE_FORMAT.format(email.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Container>
  );
}
