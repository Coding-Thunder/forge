import { z } from "zod";
import type { Currency } from "@/lib/domain/enums";

/**
 * Money helpers (isomorphic).
 *
 * Amounts are stored and computed as integer paise (minor units):
 * 9900 = ₹99.00. Forms accept rupees and convert with `moneyRupeesSchema`;
 * services only ever see paise. Formatting is deterministic (the same output
 * on the server and in the browser) and uses Indian digit grouping.
 */

/** Largest single amount FORGE accepts: ₹1,00,00,000 (one crore). */
export const MAX_AMOUNT_RUPEES = 1_00_00_000;
export const MAX_AMOUNT_MINOR = MAX_AMOUNT_RUPEES * 100;

const CURRENCY_SYMBOLS: Record<Currency, string> = { INR: "₹" };

/** Rupees (up to 2 decimals) to integer paise, rounding half away from zero. */
export function toMinor(rupees: number): number {
  if (!Number.isFinite(rupees)) throw new RangeError("toMinor: amount must be a finite number");
  const magnitude = Math.abs(rupees);
  const text = String(magnitude);
  // Shift the decimal point in the string form to avoid binary rounding errors
  // (1.005 * 100 === 100.49999999999999).
  const shifted = text.includes("e") ? magnitude * 100 : Number(`${text}e2`);
  const minor = Math.round(shifted);
  return rupees < 0 && minor !== 0 ? -minor : minor;
}

/** Integer paise to rupees. */
export function fromMinor(minor: number): number {
  if (!Number.isFinite(minor)) throw new RangeError("fromMinor: amount must be a finite number");
  return minor / 100;
}

const groupedWhole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const groupedTwoDecimals = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const COMPACT_UNITS = [
  { size: 1_00_00_000, suffix: "Cr" },
  { size: 1_00_000, suffix: "L" },
  { size: 1_000, suffix: "K" },
] as const;

function trimOneDecimal(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatCompactRupees(rupees: number): string {
  // Pick the largest unit; if rounding to one decimal reaches the next unit
  // (99,999 → "100K"), promote it ("1L").
  for (let index = 0; index < COMPACT_UNITS.length; index += 1) {
    const unit = COMPACT_UNITS[index];
    if (!unit || rupees < unit.size) continue;
    const larger = index > 0 ? COMPACT_UNITS[index - 1] : undefined;
    const scaled = Math.round((rupees / unit.size) * 10) / 10;
    if (larger && scaled * unit.size >= larger.size) {
      return `${trimOneDecimal(rupees / larger.size)}${larger.suffix}`;
    }
    return `${trimOneDecimal(rupees / unit.size)}${unit.suffix}`;
  }
  return groupedWhole.format(Math.round(rupees));
}

export interface FormatMoneyOptions {
  currency?: Currency;
  /** Short form with Indian units: ₹45K, ₹1.2L, ₹3.5Cr. */
  compact?: boolean;
}

/**
 * Format paise for display: 9900 → "₹99", 125050 → "₹1,250.50",
 * 12000000 with `compact` → "₹1.2L". Whole amounts drop the decimals.
 */
export function formatMoney(minor: number, options: FormatMoneyOptions = {}): string {
  const { currency = "INR", compact = false } = options;
  if (!Number.isFinite(minor)) throw new RangeError("formatMoney: amount must be a finite number");
  const symbol = CURRENCY_SYMBOLS[currency];
  const sign = minor < 0 ? "-" : "";
  const absoluteMinor = Math.abs(Math.round(minor));
  const rupees = absoluteMinor / 100;
  if (compact && rupees >= 1_000) return `${sign}${symbol}${formatCompactRupees(rupees)}`;
  const body = absoluteMinor % 100 === 0 ? groupedWhole.format(rupees) : groupedTwoDecimals.format(rupees);
  return `${sign}${symbol}${body}`;
}

export interface MoneyRupeesOptions {
  /** Minimum in rupees (inclusive). Default 0. */
  min?: number;
  /** Maximum in rupees (inclusive). Default MAX_AMOUNT_RUPEES. */
  max?: number;
}

const RUPEE_INPUT = /^\d+(?:\.\d{1,2})?$/;

/**
 * Zod schema for a rupee amount typed by a person ("1,250.50", 1250.5) that
 * outputs integer paise. Rejects negatives, more than two decimals and values
 * outside [min, max].
 */
export function moneyRupees(options: MoneyRupeesOptions = {}) {
  const min = options.min ?? 0;
  const max = options.max ?? MAX_AMOUNT_RUPEES;
  return z.union([z.string(), z.number()]).transform((value, ctx) => {
    const text = typeof value === "number" ? String(value) : value.trim().replace(/[₹,\s]/g, "");
    if (text === "") {
      ctx.addIssue({ code: "custom", message: "Enter an amount." });
      return z.NEVER;
    }
    if (!RUPEE_INPUT.test(text)) {
      ctx.addIssue({ code: "custom", message: "Enter an amount in rupees, with at most two decimal places." });
      return z.NEVER;
    }
    const rupees = Number(text);
    if (rupees < min) {
      ctx.addIssue({ code: "custom", message: `Enter at least ${formatMoney(toMinor(min))}.` });
      return z.NEVER;
    }
    if (rupees > max) {
      ctx.addIssue({ code: "custom", message: `Enter at most ${formatMoney(toMinor(max))}.` });
      return z.NEVER;
    }
    return toMinor(rupees);
  });
}

/** Rupee input (≥ ₹0, ≤ ₹1 crore) → integer paise. */
export const moneyRupeesSchema = moneyRupees();
/** Name used in docs/ARCHITECTURE.md §9. */
export const MoneySchema = moneyRupeesSchema;

/** An amount that is already in paise (service and action inputs). */
export const moneyMinorSchema = z
  .number()
  .int("Amounts are whole numbers of paise.")
  .min(0, "Amounts cannot be negative.")
  .max(MAX_AMOUNT_MINOR, "Amount is too large.");
