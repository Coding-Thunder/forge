import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DemoBadge } from "@/components/shared/demo-badge";
import { StatusBadge } from "@/components/shared/status-badge";
import { DEMO_BATCH_KIND_LABELS } from "@/lib/domain/enums";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { DemoBatchDTO, DemoDataOverview } from "@/server/seed/types";

/** Tables of the admin demo-data page (server components: the cells are functions). */

type CountRow = DemoDataOverview["counts"][number];

const COUNT_COLUMNS: DataTableColumn<CountRow>[] = [
  { id: "label", header: "Records", cell: (row) => row.label, mobile: "title" },
  { id: "count", header: "Demo records", align: "right", cell: (row) => <span className="type-figure">{formatNumber(row.count)}</span> },
];

/** Demo records per collection (collections without demo records are left out). */
export function DemoCountsTable({ counts }: { counts: CountRow[] }) {
  const rows = counts.filter((row) => row.count > 0);
  return <DataTable columns={COUNT_COLUMNS} rows={rows} getRowKey={(row) => row.collection} caption="Demo records by type" />;
}

/** "Sample marketplace" for the production seed's batch (pnpm marketplace:seed-production), else the kind ("Initial seed", ...). */
export function batchLabel(batch: Pick<DemoBatchDTO, "kind" | "profile">): string {
  return batch.profile === "PRODUCTION" ? "Sample marketplace" : DEMO_BATCH_KIND_LABELS[batch.kind];
}

function BatchName({ batch }: { batch: DemoBatchDTO }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-foreground">{batchLabel(batch)}</span>
        <DemoBadge label={batch.profile === "PRODUCTION" ? "Sample data" : "Demo batch"} />
      </div>
      <p className="type-caption break-all text-muted-foreground">{batch.batchId}</p>
    </div>
  );
}

function BatchStatus({ batch }: { batch: DemoBatchDTO }) {
  return (
    <div className="space-y-1">
      <StatusBadge kind="demoBatch" status={batch.status} label={batch.stale ? "Stopped" : undefined} />
      {batch.error ? <p className="type-caption max-w-xs break-words text-destructive">{batch.error}</p> : null}
    </div>
  );
}

const BATCH_COLUMNS: DataTableColumn<DemoBatchDTO>[] = [
  { id: "batch", header: "Batch", cell: (batch) => <BatchName batch={batch} />, mobile: "title" },
  { id: "status", header: "Status", cell: (batch) => <BatchStatus batch={batch} /> },
  { id: "seed", header: "Seed", cell: (batch) => <span className="type-figure">{batch.seed}</span> },
  { id: "started", header: "Started", cell: (batch) => formatDateTime(batch.startedAt) },
  { id: "finished", header: "Finished", cell: (batch) => (batch.finishedAt ? formatDateTime(batch.finishedAt) : "Not finished") },
  {
    id: "records",
    header: "Records created",
    align: "right",
    cell: (batch) => <span className="type-figure">{formatNumber(batch.total)}</span>,
  },
];

/** Recent seed and generate batches, newest first. */
export function DemoBatchesTable({ batches }: { batches: DemoBatchDTO[] }) {
  return <DataTable columns={BATCH_COLUMNS} rows={batches} getRowKey={(batch) => batch.batchId} caption="Demo data batches" mobile="cards" />;
}
