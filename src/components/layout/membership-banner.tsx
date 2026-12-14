import Link from "next/link";
import { CircleAlertIcon, ClockIcon, GemIcon } from "lucide-react";
import type { ClientViewer } from "@/components/layout/client-viewer";
import {
  membershipBannerContent,
  type MembershipBannerContent,
  type MembershipBannerTone,
} from "@/components/layout/membership-banner-content";
import { cn } from "@/lib/utils";

/**
 * Membership banner of the freelancer and client shells (Payment Shield,
 * §18): no membership, payment pending (with a link to its status page),
 * payment failed, membership ended, ending soon or cancelled. The words come
 * from `membershipBannerContent()`; this only lays them out. Server-safe (no
 * client hooks), so the style guide can render every state.
 */

const TONE_CLASSES: Record<MembershipBannerTone, { bar: string; icon: string }> = {
  info: { bar: "border-info/20 bg-info-soft", icon: "text-info" },
  warning: { bar: "border-warning/25 bg-warning-soft", icon: "text-warning" },
  danger: { bar: "border-destructive/25 bg-destructive-soft", icon: "text-destructive" },
};

const TONE_ICONS = { info: ClockIcon, warning: GemIcon, danger: CircleAlertIcon } as const;

/** The bar for given content (exported for the style guide). */
export function MembershipBannerBar({ content }: { content: MembershipBannerContent }) {
  const tone = TONE_CLASSES[content.tone];
  const Icon = TONE_ICONS[content.tone];
  return (
    <div role="region" aria-label="Membership" className={cn("border-b", tone.bar)} data-print-hidden>
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-3 sm:px-6 lg:px-8">
        <Icon className={cn("hidden size-4 shrink-0 sm:block", tone.icon)} aria-hidden />
        <p className="min-w-0 flex-1 text-foreground">
          <span className="font-medium">{content.title}.</span> <span className="text-foreground/80">{content.body}</span>
        </p>
        {content.action ? (
          <Link
            href={content.action.href}
            className="shrink-0 type-label font-medium text-primary-strong underline-offset-2 hover:underline"
          >
            {content.action.label}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

export function MembershipBanner({
  viewer,
  checkoutOpen,
  now,
}: {
  viewer: ClientViewer | null;
  checkoutOpen: boolean;
  now?: Date;
}) {
  if (!viewer) return null;
  const content = membershipBannerContent(viewer.membership, { role: viewer.role, checkoutOpen, now });
  return content ? <MembershipBannerBar content={content} /> : null;
}
