import type * as React from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DataTableSortHead, type SortDirection } from "@/components/shared/data-table-sort-head";
import { cn } from "@/lib/utils";

export type { SortDirection } from "@/components/shared/data-table-sort-head";

export interface DataTableColumn<Row> {
  id: string;
  header: string;
  cell: (row: Row) => React.ReactNode;
  /** Makes the header sortable via `?sort=<sortKey>&dir=`. The page applies the sort in its query. */
  sortKey?: string;
  defaultDirection?: SortDirection;
  align?: "left" | "right" | "center";
  /** Classes for both the header and the cells of this column (widths, wrapping). */
  className?: string;
  /** Visually hide the header text (it stays available to screen readers). */
  hideHeader?: boolean;
  /** In the mobile card layout: `title` is the card heading, `hidden` is omitted. */
  mobile?: "title" | "hidden";
}

export interface DataTableProps<Row> {
  columns: DataTableColumn<Row>[];
  rows: Row[];
  getRowKey: (row: Row) => string;
  /** Per-row actions (buttons, a dropdown menu), rendered in the last column. */
  rowActions?: (row: Row) => React.ReactNode;
  /** Shown instead of the table when there are no rows (use <EmptyState>). */
  empty?: React.ReactNode;
  /** Describes the table for screen readers. */
  caption?: string;
  /** Below `md`: `cards` turns rows into stacked cards, `scroll` scrolls the table inside its container. */
  mobile?: "cards" | "scroll";
  /** Highlight a row, e.g. unread items. */
  isRowHighlighted?: (row: Row) => boolean;
  className?: string;
}

const ALIGN: Record<NonNullable<DataTableColumn<unknown>["align"]>, string> = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
};

/**
 * Lists of records on a bordered surface. Works in Server Components: sorting
 * and pagination are URL-driven (see DataTableSortHead and Pagination), so the
 * page reads `searchParams` and queries the database accordingly.
 */
export function DataTable<Row>({
  columns,
  rows,
  getRowKey,
  rowActions,
  empty,
  caption,
  mobile = "scroll",
  isRowHighlighted,
  className,
}: DataTableProps<Row>) {
  if (rows.length === 0 && empty) return <>{empty}</>;

  const titleColumn = columns.find((column) => column.mobile === "title") ?? columns[0];
  const detailColumns = columns.filter((column) => column !== titleColumn && column.mobile !== "hidden");

  return (
    <div className={cn("overflow-hidden rounded-lg border bg-card shadow-2xs", className)}>
      <div className={cn(mobile === "cards" && "hidden md:block")}>
        <Table>
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <TableHeader className="bg-muted/50">
            <TableRow className="hover:bg-transparent">
              {columns.map((column) =>
                column.sortKey ? (
                  <DataTableSortHead
                    key={column.id}
                    label={column.header}
                    sortKey={column.sortKey}
                    defaultDirection={column.defaultDirection}
                    align={column.align}
                    className={column.className}
                  />
                ) : (
                  <TableHead key={column.id} className={cn(ALIGN[column.align ?? "left"], column.className)}>
                    {column.hideHeader ? <span className="sr-only">{column.header}</span> : column.header}
                  </TableHead>
                ),
              )}
              {rowActions ? (
                <TableHead className="w-0 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={getRowKey(row)} data-highlighted={isRowHighlighted?.(row) ? "" : undefined} className="data-highlighted:bg-primary-soft/40">
                {columns.map((column) => (
                  <TableCell key={column.id} className={cn(ALIGN[column.align ?? "left"], column.className)}>
                    {column.cell(row)}
                  </TableCell>
                ))}
                {rowActions ? (
                  <TableCell className="w-0 text-right">
                    <div className="flex items-center justify-end gap-1">{rowActions(row)}</div>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {mobile === "cards" ? (
        <ul className="divide-y md:hidden" aria-label={caption}>
          {rows.map((row) => (
            <li
              key={getRowKey(row)}
              data-highlighted={isRowHighlighted?.(row) ? "" : undefined}
              className="space-y-2.5 p-4 data-highlighted:bg-primary-soft/40"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 font-medium text-foreground">{titleColumn ? titleColumn.cell(row) : null}</div>
                {rowActions ? <div className="flex shrink-0 items-center gap-1">{rowActions(row)}</div> : null}
              </div>
              {detailColumns.length > 0 ? (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                  {detailColumns.map((column) => (
                    <div key={column.id} className="min-w-0">
                      <dt className="type-caption text-muted-foreground">{column.header}</dt>
                      <dd className="min-w-0 break-words">{column.cell(row)}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
