"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis, type TooltipContentProps } from "recharts";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * One series of weekly counts as thin bars (≤ 24 px, 4 px rounded tops on a
 * square baseline), a recessive horizontal grid, whole-number ticks and a
 * per-bar tooltip. Server components pass the data; the wrapper describes the
 * chart for screen readers and the card offers the numbers as a table.
 */

export interface WeeklyChartPoint {
  label: string;
  rangeLabel: string;
  count: number;
}

export interface WeeklyBarChartProps {
  data: WeeklyChartPoint[];
  /** Series name, e.g. "Proposals sent". */
  seriesLabel: string;
  /** Unit for the tooltip, singular and plural: ["proposal", "proposals"]. */
  unit: readonly [string, string];
  /** Summary read by screen readers instead of the drawing. */
  description: string;
  className?: string;
}

function isPoint(value: unknown): value is WeeklyChartPoint {
  if (!value || typeof value !== "object") return false;
  const point = value as Record<string, unknown>;
  return typeof point.rangeLabel === "string" && typeof point.count === "number";
}

function WeeklyTooltip({ active, payload, unit }: Pick<TooltipContentProps<number, string>, "active" | "payload"> & { unit: readonly [string, string] }) {
  const point: unknown = payload?.[0]?.payload;
  if (!active || !isPoint(point)) return null;
  return (
    <div className="grid min-w-36 gap-1 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <span className="text-muted-foreground">{point.rangeLabel}</span>
      <span className="font-medium text-foreground tabular-nums">{pluralize(point.count, unit[0], unit[1])}</span>
    </div>
  );
}

export function WeeklyBarChart({ data, seriesLabel, unit, description, className }: WeeklyBarChartProps) {
  const config = { count: { label: seriesLabel, color: "var(--chart-1)" } } satisfies ChartConfig;
  // Small counts get one tick per whole number (0, 1, 2), so the axis ends at the data instead of past it.
  const highest = data.reduce((max, point) => Math.max(max, point.count), 0);
  const tickCount = Math.min(5, Math.max(2, highest + 1));
  return (
    <div role="img" aria-label={description} className={cn("w-full", className)}>
      <ChartContainer config={config} className="aspect-auto h-52 w-full" initialDimension={{ width: 560, height: 208 }}>
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.7} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={8} />
          <YAxis allowDecimals={false} tickCount={tickCount} tickLine={false} axisLine={false} width={32} tickMargin={4} />
          <ChartTooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={(props) => <WeeklyTooltip {...props} unit={unit} />} />
          <Bar dataKey="count" name={seriesLabel} fill="var(--color-count)" radius={[4, 4, 0, 0]} maxBarSize={24} />
        </BarChart>
      </ChartContainer>
    </div>
  );
}
