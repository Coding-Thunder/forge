import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { PricingOverviewDTO } from "@/server/services/public/types";
import { introText, perMonthText, PREPAID_SUMMARY, savingsText } from "./pricing-copy";

function PriceTile({ title, price, unit, lines }: { title: string; price: string; unit: string; lines: (string | null)[] }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-5 shadow-2xs sm:p-6">
      <h3 className="type-title-4 text-foreground">{title}</h3>
      <p className="flex items-baseline gap-1.5">
        <span className="type-title-1 text-foreground">{price}</span>
        <span className="text-muted-foreground">{unit}</span>
      </p>
      <ul className="space-y-1 text-muted-foreground">
        {lines.flatMap((line) => (line ? [<li key={line}>{line}</li>] : []))}
      </ul>
    </div>
  );
}

/** The two membership prices with the real arithmetic from the settings, linking to /pricing. */
export function MembershipSummary({ pricing, className }: { pricing: PricingOverviewDTO; className?: string }) {
  return (
    <div className={cn("space-y-5", className)}>
      <div className="grid gap-4 md:grid-cols-2">
        <PriceTile
          title="Monthly"
          price={formatMoney(pricing.monthly.price)}
          unit="a month"
          lines={[introText(pricing), "Pay for one month at a time."]}
        />
        <PriceTile
          title="Annual"
          price={formatMoney(pricing.annual.price)}
          unit="a year"
          lines={[perMonthText(pricing), savingsText(pricing)]}
        />
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-muted-foreground">{PREPAID_SUMMARY}</p>
        <Button asChild variant="outline" className="self-start sm:self-auto">
          <Link href="/pricing">
            See pricing details
            <ArrowRightIcon data-icon="inline-end" aria-hidden />
          </Link>
        </Button>
      </div>
    </div>
  );
}
