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
 * setting could not be read), in the future tense for Razorpay while checkout
 * is closed. Never escrow or payment protection (§21).
 */
export function milestoneRecordText(mode: PaymentMode | null, checkoutOpen = true): string {
  const record = "Contracts are split into milestones with a record of what was submitted, approved and paid.";
  if (mode === "RAZORPAY") {
    const pay = checkoutOpen ? "Clients pay approved milestones through Razorpay" : "Once payments open, clients will pay approved milestones through Razorpay";
    return `${record} ${pay} and each payment is recorded against its milestone. FORGE does not offer escrow or payment protection.`;
  }
  if (mode === "OFF_PLATFORM") {
    return `${record} Clients pay freelancers directly: the client records each payment and the freelancer confirms it. FORGE keeps the record; it does not hold or guarantee project payments.`;
  }
  return `${record} FORGE does not offer escrow or payment protection.`;
}

/**
 * The email point, and its form while samples are on show: sample accounts
 * were generated and never confirmed an address, so it speaks of real ones (§17).
 */
const EMAIL_POINT = "Accounts confirm their email address before they pay for a membership, post jobs, send proposals or message other members.";
const EMAIL_POINT_WITH_SAMPLES =
  "Real accounts confirm their email address before they pay for a membership, post jobs, send proposals or message other members.";

/**
 * The payments point, in the future tense while checkout is closed (§18, §21):
 * it never describes Razorpay checkout as working before it opens.
 */
function paymentsPoint(checkoutOpen: boolean): string {
  const processor = checkoutOpen
    ? "Membership payments go through Razorpay."
    : "Membership payments will go through Razorpay once checkout opens.";
  return `${processor} A membership starts only after FORGE’s server has verified the payment, and every payment comes with a receipt and an invoice.`;
}

function trustPoints(mode: PaymentMode | null, samples: boolean, checkoutOpen: boolean): TrustPoint[] {
  return [
    {
      id: "email",
      title: "Verified email addresses",
      body: samples ? EMAIL_POINT_WITH_SAMPLES : EMAIL_POINT,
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
      body: paymentsPoint(checkoutOpen),
      icon: ReceiptTextIcon,
    },
    {
      id: "milestones",
      title: "Milestone records",
      body: milestoneRecordText(mode, checkoutOpen),
      icon: MilestoneIcon,
    },
  ];
}

export interface TrustPointsProps {
  milestonePaymentsMode: PaymentMode | null;
  /** Samples are on show (`getSampleDisclosure()` is not null). */
  samples?: boolean;
  /** `isPaymentsConfigured()`: new membership checkouts can start (§21). */
  checkoutOpen: boolean;
  className?: string;
}

/** What FORGE actually does to keep work on the platform clear (no guarantees it does not make). */
export function TrustPoints({ milestonePaymentsMode, samples = false, checkoutOpen, className }: TrustPointsProps) {
  return (
    <ul className={cn("grid gap-4 sm:grid-cols-2", className)}>
      {trustPoints(milestonePaymentsMode, samples, checkoutOpen).map((point) => {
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
