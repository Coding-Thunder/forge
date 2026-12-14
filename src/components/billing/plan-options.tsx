"use client";

import { useState } from "react";
import type { Route } from "next";
import { CheckIcon } from "lucide-react";
import { annualSavingsText, introOfferText, payButtonLabel, type PricingCopyInput } from "@/components/billing/copy";
import { CheckoutButton } from "@/components/billing/checkout-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SubscriptionPlan } from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { PlanOptionDTO } from "@/server/services/billing/types";

export interface PlanOptionsProps {
  plans: PlanOptionDTO[];
  pricing: PricingCopyInput;
  /** Preselected plan (`?plan=`); MONTHLY otherwise. */
  initialPlan?: SubscriptionPlan;
  next: Route;
  /** Purchase disabled (checkout closed, email unverified, renewal window not open). */
  disabled?: boolean;
  /** Tax note under the prices, e.g. "Prices include GST 18%". */
  taxNote?: string | null;
  className?: string;
}

const PLAN_TITLES: Record<SubscriptionPlan, string> = { MONTHLY: "Monthly", ANNUAL: "Annual" };
const CHOOSE_LABELS: Record<SubscriptionPlan, string> = { MONTHLY: "Choose monthly", ANNUAL: "Choose annual" };

/** The two billing periods of the one FORGE membership, and checkout for the chosen one. */
export function PlanOptions({ plans, pricing, initialPlan = "MONTHLY", next, disabled = false, taxNote, className }: PlanOptionsProps) {
  const [selected, setSelected] = useState<SubscriptionPlan>(
    plans.some((option) => option.plan === initialPlan) ? initialPlan : (plans[0]?.plan ?? "MONTHLY"),
  );
  const chosen = plans.find((option) => option.plan === selected) ?? plans[0];

  return (
    <div className={cn("flex flex-col gap-5", className)}>
      <div className="grid gap-3 md:grid-cols-2" role="group" aria-label="Billing period">
        {plans.map((option) => {
          const active = option.plan === selected;
          const intro = option.plan === "MONTHLY" ? introOfferText(pricing, option.introPeriodsLeft) : null;
          const savings = option.plan === "ANNUAL" ? annualSavingsText(option.annualSavings, pricing.monthly) : null;
          return (
            <div
              key={option.plan}
              className={cn(
                "flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 transition-colors sm:p-5",
                active ? "border-primary ring-1 ring-primary" : "border-border",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="type-title-4">{PLAN_TITLES[option.plan]}</h3>
                {option.plan === "ANNUAL" && option.annualSavings ? (
                  <Badge variant="success">Save {formatMoney(option.annualSavings)}</Badge>
                ) : null}
                {option.plan === "MONTHLY" && option.introApplies ? <Badge variant="ember">Introductory price</Badge> : null}
              </div>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="type-title-2 tabular-nums">{formatMoney(option.price)}</span>
                <span className="text-muted-foreground">{option.plan === "MONTHLY" ? "for 1 month" : "for 12 months"}</span>
                {option.introApplies && option.price !== option.regularPrice ? (
                  <span className="text-muted-foreground line-through">{formatMoney(option.regularPrice)}</span>
                ) : null}
              </div>
              <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
                {intro ? <li>{intro}.</li> : null}
                {option.plan === "MONTHLY" && !intro ? <li>{formatMoney(option.regularPrice)} for each month you buy.</li> : null}
                {option.plan === "ANNUAL" ? <li>Works out to {formatMoney(option.perMonthEquivalent)} a month, paid once for the year.</li> : null}
                {savings ? <li>{savings}.</li> : null}
              </ul>
              <Button
                type="button"
                variant={active ? "secondary" : "outline"}
                aria-pressed={active}
                onClick={() => setSelected(option.plan)}
                className="mt-auto w-full"
              >
                {active ? <CheckIcon data-icon="inline-start" aria-hidden /> : null}
                {CHOOSE_LABELS[option.plan]}
              </Button>
            </div>
          );
        })}
      </div>
      {chosen ? (
        <div className="flex flex-col gap-2">
          <CheckoutButton plan={chosen.plan} next={next} label={payButtonLabel(chosen.price)} disabled={disabled} />
          {taxNote ? <p className="type-caption text-muted-foreground">{taxNote}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
