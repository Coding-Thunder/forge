import { formatNumber } from "@/lib/format";

/** 0.4567 → "45.7%"; null → "—". */
export function formatRate(rate: number | null): string {
  return rate === null ? "—" : `${formatNumber(rate * 100, 1)}%`;
}
