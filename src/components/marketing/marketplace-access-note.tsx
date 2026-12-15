import Link from "next/link";
import { LockIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Role } from "@/lib/domain/enums";
import { cn } from "@/lib/utils";
import { HIRE_TALENT, JOIN_AS_FREELANCER } from "./ctas";

export interface AccessNoteViewer {
  role: Role | null;
  isDemo: boolean;
  membership: { hasAccess: boolean };
}

/** What visitors read, and its form while checkout is closed (§18: no "choose a membership" then). */
const VISITOR_NOTE = "Jobs and freelancer profiles are open to members. Create an account to get started, then choose a membership.";
const VISITOR_NOTE_CHECKOUT_CLOSED =
  "Jobs and freelancer profiles are open to members. You can create an account and set up your profile now; membership checkout is not open yet.";
/** What signed-in accounts without membership access read, and its form while checkout is closed. */
const MEMBER_NOTE = "Your account needs a membership to open jobs and freelancer profiles, apply and hire.";
const MEMBER_NOTE_CHECKOUT_CLOSED =
  "Your account needs a membership to open jobs and freelancer profiles, apply and hire. Membership checkout is not open yet.";

/**
 * Says plainly that the marketplace behind the links is for members (§18):
 * visitors are invited to join (and told that checkout is not open yet while
 * it is closed), signed-in accounts without membership access are pointed to
 * /membership ("About membership" while checkout is closed, as
 * `dashboardLabelFor` says then). Members, staff and demo accounts see nothing.
 */
export function MarketplaceAccessNote({
  viewer,
  checkoutOpen,
  className,
}: {
  viewer: AccessNoteViewer | null;
  /** `isPaymentsConfigured()`: new membership checkouts can start (§21). */
  checkoutOpen: boolean;
  className?: string;
}) {
  if (viewer && (viewer.membership.hasAccess || viewer.isDemo || viewer.role === "ADMIN" || viewer.role === "SUPER_ADMIN")) {
    return null;
  }
  return (
    <aside
      aria-label="Membership"
      className={cn(
        "flex flex-col gap-4 rounded-lg border bg-card p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="flex gap-3">
        <LockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <p className="text-muted-foreground">
          {viewer
            ? checkoutOpen
              ? MEMBER_NOTE
              : MEMBER_NOTE_CHECKOUT_CLOSED
            : checkoutOpen
              ? VISITOR_NOTE
              : VISITOR_NOTE_CHECKOUT_CLOSED}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {viewer ? (
          <Button asChild size="sm">
            <Link href="/membership">{checkoutOpen ? "See membership options" : "About membership"}</Link>
          </Button>
        ) : (
          <>
            <Button asChild size="sm">
              <Link href={JOIN_AS_FREELANCER.href}>{JOIN_AS_FREELANCER.label}</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={HIRE_TALENT.href}>{HIRE_TALENT.label}</Link>
            </Button>
          </>
        )}
      </div>
    </aside>
  );
}
