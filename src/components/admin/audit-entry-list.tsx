import type { Route } from "next";
import Link from "next/link";
import { KeyValueList } from "@/components/shared/key-value-list";
import { RelativeTime } from "@/components/shared/relative-time";
import { ToneBadge } from "@/components/shared/status-badge";
import { formatDateTime } from "@/lib/format";
import type { AdminAuditEntryDTO } from "@/server/services/admin/audit-logs";

/** Audit entries with their (redacted) metadata as a key-value list. */
export function AuditEntryList({ entries, showTarget = true }: { entries: AdminAuditEntryDTO[]; showTarget?: boolean }) {
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {entries.map((entry) => (
        <li key={entry.id} className="space-y-2 px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">{entry.action}</code>
            {entry.supportSessionId ? <ToneBadge tone="info">During support view</ToneBadge> : null}
            <span className="ml-auto text-xs text-muted-foreground" title={formatDateTime(entry.createdAt)}>
              <RelativeTime date={entry.createdAt} />
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            <span className="text-foreground">
              {entry.actor ? (
                <Link href={`/admin/users/${entry.actor.id}` as Route} className="hover:underline">
                  {entry.actor.fullName}
                </Link>
              ) : (
                "System"
              )}
            </span>
            {entry.actorRole ? <span> ({entry.actorRole.toLowerCase().replace("_", " ")})</span> : null}
            <span> on {entry.targetType}</span>
            {showTarget && entry.targetUser ? (
              <>
                <span> · user </span>
                <Link href={`/admin/users/${entry.targetUser.id}` as Route} className="text-foreground hover:underline">
                  {entry.targetUser.fullName}
                </Link>
              </>
            ) : null}
            {entry.targetId && !entry.targetUser ? <span className="font-mono text-xs"> · {entry.targetId}</span> : null}
          </p>
          {entry.metadata.length > 0 ? (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground select-none hover:text-foreground">
                Details ({entry.metadata.length})
              </summary>
              <KeyValueList
                className="mt-2 rounded-md border bg-muted/30 px-3 py-2"
                items={entry.metadata.map((item) => ({ label: item.key, value: item.value }))}
              />
            </details>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
