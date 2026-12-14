import { MailWarningIcon } from "lucide-react";
import type { ClientViewer } from "@/components/layout/client-viewer";
import { ResendVerificationButton } from "@/components/layout/resend-verification-button";

/**
 * Persistent reminder for signed-in members whose email address is not
 * verified yet (verification gates interactions with other members, §10).
 * Hidden during support view. `preview` (style guide) disables the resend button.
 */
export function EmailVerificationBanner({ viewer, preview = false }: { viewer: ClientViewer | null; preview?: boolean }) {
  if (!viewer || viewer.emailVerified || viewer.supportView) return null;
  return (
    <div role="region" aria-label="Email verification" className="border-b border-warning/25 bg-warning-soft" data-print-hidden>
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-3 sm:px-6 lg:px-8">
        <MailWarningIcon className="hidden size-4 shrink-0 text-warning sm:block" aria-hidden />
        <p className="min-w-0 flex-1 text-foreground">
          <span className="font-medium">Verify your email address.</span>{" "}
          <span className="text-foreground/80">
            We sent a link to <span className="font-medium break-all">{viewer.email}</span>. You need a verified address to post jobs, send
            proposals, message members and make payments.
          </span>
        </p>
        <ResendVerificationButton disabled={preview} />
      </div>
    </div>
  );
}
