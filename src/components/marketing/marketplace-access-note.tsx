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

/**
 * Says plainly that the marketplace behind the links is for members (§18):
 * visitors are invited to join, signed-in accounts without membership access
 * are pointed to /membership. Members, staff and demo accounts see nothing.
 */
export function MarketplaceAccessNote({ viewer, className }: { viewer: AccessNoteViewer | null; className?: string }) {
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
            ? "Your account needs a membership to open jobs and freelancer profiles, apply and hire."
            : "Jobs and freelancer profiles are open to members. Create an account to get started, then choose a membership."}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {viewer ? (
          <Button asChild size="sm">
            <Link href="/membership">See membership options</Link>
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
