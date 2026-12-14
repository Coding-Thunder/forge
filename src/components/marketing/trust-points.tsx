import { EyeIcon, MailCheckIcon, MilestoneIcon, ReceiptTextIcon, type LucideIcon } from "lucide-react";
import type { PaymentMode } from "@/lib/domain/enums";
import { cn } from "@/lib/utils";

interface TrustPoint {
  id: string;
  title: string;
  body: string;
  icon: LucideIcon;
}

/**
 * How milestone payments are recorded, by the platform setting (null when the
 * setting could not be read). Never escrow or payment protection (§21).
 */
export function milestoneRecordText(mode: PaymentMode | null): string {
  const record = "Contracts are split into milestones with a record of what was submitted, approved and paid.";
  if (mode === "RAZORPAY") {
    return `${record} Clients pay approved milestones through Razorpay and each payment is recorded against its milestone. FORGE does not offer escrow or payment protection.`;
  }
  if (mode === "OFF_PLATFORM") {
    return `${record} Clients pay freelancers directly: the client records each payment and the freelancer confirms it. FORGE keeps the record; it does not hold or guarantee project payments.`;
  }
  return `${record} FORGE does not offer escrow or payment protection.`;
}

function trustPoints(mode: PaymentMode | null): TrustPoint[] {
  return [
    {
      id: "email",
      title: "Verified email addresses",
      body: "Accounts confirm their email address before they pay for a membership, post jobs, send proposals or message other members.",
      icon: MailCheckIcon,
    },
    {
      id: "support",
      title: "Audited, read-only support access",
      body: "When FORGE staff open an account to help, they must give a reason, the view is read-only, it expires after 30 minutes and it is recorded in an audit log.",
      icon: EyeIcon,
    },
    {
      id: "payments",
      title: "Server-verified membership payments",
      body: "Membership payments go through Razorpay. A membership starts only after FORGE's server has verified the payment, and every payment comes with a receipt and an invoice.",
      icon: ReceiptTextIcon,
    },
    {
      id: "milestones",
      title: "Milestone records",
      body: milestoneRecordText(mode),
      icon: MilestoneIcon,
    },
  ];
}

/** What FORGE actually does to keep work on the platform clear (no guarantees it does not make). */
export function TrustPoints({ milestonePaymentsMode, className }: { milestonePaymentsMode: PaymentMode | null; className?: string }) {
  return (
    <ul className={cn("grid gap-4 sm:grid-cols-2", className)}>
      {trustPoints(milestonePaymentsMode).map((point) => {
        const Icon = point.icon;
        return (
          <li key={point.id} className="flex gap-4 rounded-xl border bg-card p-5 shadow-2xs">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
              <Icon className="size-5" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block type-title-4 text-foreground">{point.title}</span>
              <span className="mt-1 block text-muted-foreground">{point.body}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
