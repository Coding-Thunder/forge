import Link from "next/link";
import { CheckIcon } from "lucide-react";
import { limitsText } from "@/components/billing/copy";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SubscriptionPlan } from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { PricingCta, PricingOverviewDTO } from "@/server/services/public/types";
import { introText, perMonthText, savingsText } from "./pricing-copy";

interface PlanView {
  plan: SubscriptionPlan;
  title: string;
  price: number;
  unit: string;
  badge: string | null;
  lines: string[];
}

/** "First 2 months ₹79 each" ("First month ₹79" for one payment): the offer itself, since the card's big figure is the regular price. */
function introBadge(intro: PricingOverviewDTO["intro"]): string | null {
  if (!intro) return null;
  const price = formatMoney(intro.price);
  return intro.periods === 1 ? `First month ${price}` : `First ${intro.periods} months ${price} each`;
}

function planViews(pricing: PricingOverviewDTO): PlanView[] {
  const compact = (lines: (string | null)[]) => lines.filter((line): line is string => Boolean(line));
  return [
    {
      plan: "MONTHLY",
      title: "Monthly",
      price: pricing.monthly.price,
      unit: "a month",
      badge: introBadge(pricing.intro),
      lines: compact([introText(pricing), "Prepaid for 1 month at a time"]),
    },
    {
      plan: "ANNUAL",
      title: "Annual",
      price: pricing.annual.price,
      unit: "a year",
      badge: pricing.annualSavingsPercent ? `Save ${pricing.annualSavingsPercent}%` : null,
      lines: compact([perMonthText(pricing), savingsText(pricing), "Prepaid for 12 months at once"]),
    },
  ];
}

/** The two billing periods of the one FORGE membership, with the viewer's call to action. */
export function PricingPlans({ pricing, cta, className }: { pricing: PricingOverviewDTO; cta: PricingCta; className?: string }) {
  return (
    <div className={cn("grid gap-4 md:grid-cols-2", className)}>
      {planViews(pricing).map((view) => {
        const link = cta.plans?.[view.plan] ?? null;
        return (
          <section
            key={view.plan}
            aria-labelledby={`plan-${view.plan}`}
            className="flex flex-col gap-5 rounded-xl border bg-card p-5 shadow-2xs sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id={`plan-${view.plan}`} className="type-title-3 text-foreground">
                {view.title}
              </h2>
              {view.badge ? <Badge variant="ember">{view.badge}</Badge> : null}
            </div>
            <p className="flex items-baseline gap-1.5">
              <span className="type-display text-foreground">{formatMoney(view.price)}</span>
              <span className="text-muted-foreground">{view.unit}</span>
            </p>
            <ul className="space-y-2">
              {view.lines.map((line) => (
                <li key={line} className="flex gap-2 text-muted-foreground">
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            {link ? (
              <Button asChild size="xl" variant={view.plan === "ANNUAL" ? "default" : "outline"} className="mt-auto">
                <Link href={link.href}>{link.label}</Link>
              </Button>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

const FREELANCER_UNLOCKS = [
  "Answer invitations from clients",
  "Message clients, agree contracts and deliver milestones",
  "Appear in freelancer search with your profile and portfolio",
] as const;

const CLIENT_UNLOCKS = [
  "Invite freelancers to apply to your jobs",
  "Review proposals, message freelancers and hire",
  "Agree contracts and approve milestones",
] as const;

/** What a membership unlocks for each role, with the limits from the settings. */
export function MembershipUnlocks({ pricing, className }: { pricing: PricingOverviewDTO; className?: string }) {
  const limits = limitsText(pricing.limits);
  const groups = [
    { id: "freelancers", title: "Freelancers", items: [limits.proposals, ...FREELANCER_UNLOCKS] },
    { id: "clients", title: "Clients", items: [limits.openJobs, ...CLIENT_UNLOCKS] },
  ];
  return (
    <div className={cn("grid gap-4 md:grid-cols-2", className)}>
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={`unlocks-${group.id}`} className="rounded-xl border bg-card p-5 shadow-2xs sm:p-6">
          <h3 id={`unlocks-${group.id}`} className="type-title-4 text-foreground">
            {group.title}
          </h3>
          <ul className="mt-4 space-y-2.5">
            {group.items.map((item) => (
              <li key={item} className="flex gap-2">
                <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
