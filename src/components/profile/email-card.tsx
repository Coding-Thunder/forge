import Link from "next/link";
import { toRoute } from "@/components/layout/nav";
import { ResendVerificationButton } from "@/components/layout/resend-verification-button";
import { Badge } from "@/components/ui/badge";

/** The sign-in email with its verification status. Changing it goes through support. */
export function EmailCard({ email, verified, readOnly }: { email: string; verified: boolean; readOnly: boolean }) {
  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-medium break-all text-foreground">{email}</span>
        {verified ? <Badge variant="success">Verified</Badge> : <Badge variant="warning">Not verified</Badge>}
      </p>
      {verified ? null : (
        <div className="flex flex-col gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">Verify your address to buy a membership and to receive receipts. Open the link we emailed you.</p>
          <ResendVerificationButton disabled={readOnly} />
        </div>
      )}
      <p className="type-caption text-muted-foreground">
        <Link href={toRoute("/contact")} className="font-medium text-foreground underline underline-offset-2">
          Contact support
        </Link>{" "}
        to change your email.
      </p>
    </div>
  );
}
