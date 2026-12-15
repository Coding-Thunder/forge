import type { Route } from "next";
import Link from "next/link";
import { KeyValueList } from "@/components/shared/key-value-list";
import { RelativeTime } from "@/components/shared/relative-time";
import { ToneBadge } from "@/components/shared/status-badge";
import { formatDateTime } from "@/lib/format";
import type { AdminAuditEntryDTO } from "@/server/services/admin/audit-logs";

/** The stored target type in words: "demo_data" → "demo data", "platformSettings" → "platform settings", "Job" → "job". */
function targetTypeLabel(targetType: string): string {
  return targetType
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
}

/** Audit entries with their (redacted) metadata as a key-value list. */
export function AuditEntryList({ entries, showTarget = true }: { entries: AdminAuditEntryDTO[]; showTarget?: boolean }) {
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {entries.map((entry) => {
        const targetLabel = targetTypeLabel(entry.targetType);
        const isUserTarget = entry.targetType === "user";
        const targetUser = showTarget ? entry.targetUser : null;
        // Someone acting on their own account (or their own subscription, withdrawal, …): no second copy of the name.
        const ownRecord = targetUser !== null && entry.actor !== null && entry.actor.id === targetUser.id;
        return (
          <li key={entry.id} className="space-y-2 px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">{entry.action}</code>
              {entry.supportSessionId ? <ToneBadge tone="info">During support view</ToneBadge> : null}
              {/* The exact India time stays visible (touch screens show no tooltips); the relative time is secondary. */}
              <span className="ml-auto text-xs text-muted-foreground">
                <time dateTime={entry.createdAt} className="whitespace-nowrap">
                  {formatDateTime(entry.createdAt)}
                </time>{" "}
                <span className="whitespace-nowrap">
                  (<RelativeTime date={entry.createdAt} />)
                </span>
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
              {ownRecord ? (
                <span> on their own {isUserTarget ? "account" : targetLabel}</span>
              ) : targetUser ? (
                <>
                  <span> on {isUserTarget ? "user" : `${targetLabel} · user`} </span>
                  <Link href={`/admin/users/${targetUser.id}` as Route} className="text-foreground hover:underline">
                    {targetUser.fullName}
                  </Link>
                </>
              ) : (
                <span> on {targetLabel}</span>
              )}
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
        );
      })}
    </ul>
  );
}
