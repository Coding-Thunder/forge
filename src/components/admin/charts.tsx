"use client";

import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { formatNumber } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * Admin charts (F8). Series take the validated categorical slots chart-1..5
 * in a fixed order (never cycled); bars are at most 24px with a 4px rounded
 * data end; the grid is a hairline; every chart has a hover tooltip and a
 * "Show as table" view, and text stays in the text colours.
 */

export type ChartValueFormat = "number" | "money";

export interface ChartSeries {
  key: string;
  label: string;
}

function formatValue(value: number, format: ChartValueFormat): string {
  return format === "money" ? formatMoney(value) : formatNumber(value);
}

function axisValue(value: number, format: ChartValueFormat): string {
  if (format === "money") return formatMoney(value, { compact: true });
  return formatNumber(value, 0);
}

/** Reads a numeric field from a chart row (DTO interfaces have no index signature). */
function readNumber(row: object | undefined, key: string): number {
  if (!row) return 0;
  const value: unknown = (row as Record<string, unknown>)[key];
  return typeof value === "number" ? value : Number(value ?? 0);
}

function seriesConfig(series: ChartSeries[]): ChartConfig {
  return Object.fromEntries(series.map((entry, index) => [entry.key, { label: entry.label, color: `var(--chart-${index + 1})` }]));
}

interface TooltipEntry {
  key: string;
  label: string;
  color: string;
  value: number;
}

function TooltipBody({ title, entries, format }: { title: string | null; entries: TooltipEntry[]; format: ChartValueFormat }) {
  if (entries.length === 0) return null;
  return (
    <div className="grid min-w-36 gap-1.5 rounded-lg border bg-background px-2.5 py-2 text-xs shadow-lg">
      {title ? <p className="font-medium text-foreground">{title}</p> : null}
      {entries.map((entry) => (
        <div key={entry.key} className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span aria-hidden className="size-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: entry.color }} />
            {entry.label}
          </span>
          <span className="font-medium text-foreground tabular-nums">{formatValue(entry.value, format)}</span>
        </div>
      ))}
    </div>
  );
}

function DataTableView<Row extends object>({
  rows,
  labelKey,
  labelHeader,
  series,
  format,
}: {
  rows: Row[];
  labelKey: keyof Row & string;
  labelHeader: string;
  series: ChartSeries[];
  format: ChartValueFormat;
}) {
  return (
    <details className="group mt-3 text-sm">
      <summary className="cursor-pointer text-muted-foreground select-none hover:text-foreground">Show as table</summary>
      <div className="mt-2 max-h-72 overflow-auto rounded-md border">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-muted text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                {labelHeader}
              </th>
              {series.map((entry) => (
                <th key={entry.key} scope="col" className="px-3 py-2 text-right font-medium">
                  {entry.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${String(row[labelKey])}-${index}`} className="border-t">
                <th scope="row" className="px-3 py-1.5 font-normal text-foreground">
                  {String(row[labelKey])}
                </th>
                {series.map((entry) => (
                  <td key={entry.key} className="px-3 py-1.5 text-right text-foreground tabular-nums">
                    {formatValue(readNumber(row, entry.key), format)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export interface ColumnChartProps<Row extends object> {
  /** Accessible description of what the chart shows. */
  title: string;
  data: Row[];
  /** Short axis label per row (e.g. "Dec ’26"). */
  xKey: keyof Row & string;
  /** Long label per row for tooltips and the table (e.g. "Dec 2026"). */
  labelKey: keyof Row & string;
  series: ChartSeries[];
  stacked?: boolean;
  format?: ChartValueFormat;
  className?: string;
}

/** Vertical bars over time (one series, or stacked series with a legend). */
export function ColumnChart<Row extends object>({
  title,
  data,
  xKey,
  labelKey,
  series,
  stacked = false,
  format = "number",
  className,
}: ColumnChartProps<Row>) {
  const config = seriesConfig(series);
  return (
    <figure className={cn("min-w-0", className)}>
      <ChartContainer config={config} className="aspect-auto h-60 w-full" role="img" aria-label={title}>
        <BarChart data={data} margin={{ top: 8, right: 20, bottom: 0, left: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} strokeDasharray="0" className="stroke-border" />
          {/*
            Every nth period, counted back from the latest one: evenly spaced, and the current period is always
            labelled. A latest label that overflowed the chart would be left as the only tick, so the right
            margin leaves room for it, centred on the last bar, even on a 360 px screen.
          */}
          <XAxis dataKey={String(xKey)} tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} interval="equidistantPreserveEnd" />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={format === "money" ? 64 : 40}
            allowDecimals={false}
            tickFormatter={(value: number) => axisValue(value, format)}
          />
          <ChartTooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0]?.payload as Row | undefined;
              return (
                <TooltipBody
                  title={row ? String(row[labelKey]) : null}
                  format={format}
                  entries={series.map((entry, index) => ({
                    key: entry.key,
                    label: entry.label,
                    color: `var(--chart-${index + 1})`,
                    value: readNumber(row, entry.key),
                  }))}
                />
              );
            }}
          />
          {series.length > 1 ? <ChartLegend verticalAlign="bottom" content={<ChartLegendContent />} /> : null}
          {series.map((entry, index) => (
            <Bar
              key={entry.key}
              dataKey={entry.key}
              name={entry.label}
              fill={`var(--color-${entry.key})`}
              stackId={stacked ? "stack" : undefined}
              maxBarSize={24}
              radius={!stacked || index === series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
              stroke={stacked ? "var(--card)" : undefined}
              strokeWidth={stacked ? 1 : 0}
            />
          ))}
        </BarChart>
      </ChartContainer>
      <DataTableView rows={data} labelKey={labelKey} labelHeader="Period" series={series} format={format} />
    </figure>
  );
}

export interface BarListItem {
  key: string;
  label: string;
  value: number;
}

export interface BarListChartProps {
  title: string;
  items: BarListItem[];
  valueLabel: string;
  format?: ChartValueFormat;
  /** Label column header in the table view. */
  labelHeader?: string;
  className?: string;
}

/** Horizontal bars for ranked or ordered categories (one series, values shown at the bar ends). */
export function BarListChart({ title, items, valueLabel, format = "number", labelHeader = "Item", className }: BarListChartProps) {
  const config: ChartConfig = { value: { label: valueLabel, color: "var(--chart-1)" } };
  const height = Math.max(120, items.length * 36 + 16);
  return (
    <figure className={cn("min-w-0", className)}>
      <ChartContainer config={config} className="aspect-auto w-full" style={{ height }} role="img" aria-label={title}>
        <BarChart data={items} layout="vertical" margin={{ top: 0, right: 48, bottom: 0, left: 0 }} barCategoryGap="25%">
          <CartesianGrid horizontal={false} strokeDasharray="0" className="stroke-border" />
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis
            type="category"
            dataKey="label"
            tickLine={false}
            axisLine={false}
            // Wide enough for "Active (complimentary)" on one line (recharts measures labels at the 14 px body size).
            width={176}
            tick={{ fontSize: 12 }}
            interval={0}
          />
          <ChartTooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0]?.payload as BarListItem | undefined;
              return (
                <TooltipBody
                  title={row?.label ?? null}
                  format={format}
                  entries={[{ key: "value", label: valueLabel, color: "var(--chart-1)", value: row?.value ?? 0 }]}
                />
              );
            }}
          />
          {/* minPointSize: a zero row keeps a hairline bar, so its "0" label still shows (recharts drops empty bars). */}
          <Bar dataKey="value" name={valueLabel} fill="var(--color-value)" maxBarSize={24} radius={[0, 4, 4, 0]} minPointSize={2}>
            <LabelList
              dataKey="value"
              position="right"
              className="fill-foreground"
              fontSize={12}
              formatter={(value) => (typeof value === "number" ? axisValue(value, format) : "")}
            />
          </Bar>
        </BarChart>
      </ChartContainer>
      <DataTableView
        rows={items}
        labelKey="label"
        labelHeader={labelHeader}
        series={[{ key: "value", label: valueLabel }]}
        format={format}
      />
    </figure>
  );
}
