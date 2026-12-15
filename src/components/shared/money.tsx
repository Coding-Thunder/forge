import type { Currency } from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

const PER_LABELS = { hour: "/hr", month: "/mo", year: "/yr" } as const;
export type MoneyPer = keyof typeof PER_LABELS;

export interface MoneyProps {
  /** Integer paise. */
  amount: number;
  currency?: Currency;
  /** Short Indian units (₹45K, ₹1.2L); the exact amount is in the tooltip. */
  compact?: boolean;
  per?: MoneyPer;
  className?: string;
}

/** Formats paise for display in the monospace figure style. */
export function Money({ amount, currency = "INR", compact = false, per, className }: MoneyProps) {
  const text = formatMoney(amount, { currency, compact });
  const exact = compact ? formatMoney(amount, { currency }) : undefined;
  return (
    <span data-slot="money" className={cn("type-figure whitespace-nowrap", className)} title={exact !== text ? exact : undefined}>
      {text}
      {per ? <span className="font-sans text-[0.85em] text-muted-foreground">{PER_LABELS[per]}</span> : null}
    </span>
  );
}

export interface MoneyRangeProps {
  /** Integer paise; null when open-ended. */
  min: number | null;
  max: number | null;
  currency?: Currency;
  /** Short Indian units (₹20K – ₹1.2L); the exact range is in the tooltip. */
  compact?: boolean;
  per?: MoneyPer;
  className?: string;
}

/** "₹20K – ₹50K", "From ₹20K", "Up to ₹50K"; null when neither end is set. */
function rangeText(min: number | null, max: number | null, format: (value: number) => string): string | null {
  if (min !== null && max !== null) return min === max ? format(min) : `${format(min)} – ${format(max)}`;
  if (min !== null) return `From ${format(min)}`;
  if (max !== null) return `Up to ${format(max)}`;
  return null;
}

/** "₹20K – ₹50K", "From ₹20K", "Up to ₹50K". */
export function MoneyRange({ min, max, currency = "INR", compact = false, per, className }: MoneyRangeProps) {
  const suffix = per ? <span className="font-sans text-[0.85em] text-muted-foreground">{PER_LABELS[per]}</span> : null;
  const text = rangeText(min, max, (value) => formatMoney(value, { currency, compact }));
  if (text === null) return <span className={cn("text-muted-foreground", className)}>Not specified</span>;
  const exact = compact ? rangeText(min, max, (value) => formatMoney(value, { currency })) : null;
  return (
    <span data-slot="money" className={cn("type-figure whitespace-nowrap", className)} title={exact && exact !== text ? exact : undefined}>
      {text}
      {suffix}
    </span>
  );
}
