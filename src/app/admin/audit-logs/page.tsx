import type { Metadata } from "next";
import { ScrollTextIcon } from "lucide-react";
import { AuditEntryList } from "@/components/admin/audit-entry-list";
import { AuditLogFilters } from "@/components/admin/audit-log-filters";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { parsePageParams } from "@/lib/pagination";
import { requireRole } from "@/server/auth/viewer";
import { listAuditLogs, parseAuditLogFilters } from "@/server/services/admin/audit-logs";

export const metadata: Metadata = { title: "Audit log" };

export default async function AdminAuditLogsPage({ searchParams }: PageProps<"/admin/audit-logs">) {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const query = await searchParams;
  const filters = parseAuditLogFilters(query);
  const page = await listAuditLogs(viewer, filters, parsePageParams(query, { pageSize: 30 }));
  const filtered = Boolean(filters.actor || filters.action || filters.target || filters.from || filters.to);

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every important change on FORGE: who did it, to whom and when, newest first. Secrets and payout details are never stored here."
      />
      <div className="space-y-4">
        <AuditLogFilters initial={filters} />
        {page.unknownAccounts.length > 0 ? (
          <Alert variant="warning">
            <AlertDescription>
              {page.unknownAccounts.includes("actor") && page.unknownAccounts.includes("target")
                ? "No account matches the actor or the target you entered."
                : page.unknownAccounts.includes("actor")
                  ? "No account matches the actor you entered. Use an email address or a user id."
                  : "No account matches the target you entered. Use an email address or a user id."}
            </AlertDescription>
          </Alert>
        ) : null}
        {page.items.length === 0 ? (
          <EmptyState
            icon={ScrollTextIcon}
            title={filtered ? "No entries match these filters" : "No audit entries yet"}
            description={
              filtered
                ? "Widen the date range or use a shorter action prefix, such as “user.” or “payments.”."
                : "Entries appear as people sign in, change settings and act on records."
            }
          />
        ) : (
          <AuditEntryList entries={page.items} />
        )}
        <Pagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} itemLabel="entries" />
      </div>
    </>
  );
}
