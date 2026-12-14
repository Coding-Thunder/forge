import { FileWarningIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The notice every policy page shows until a SUPER_ADMIN switches on "Legal
 * pages reviewed" (`legal.reviewed`, docs/ARCHITECTURE.md §28).
 */
export const DRAFT_NOTICE_TITLE = "Draft — pending legal review";

export function DraftNotice({ className }: { className?: string }) {
  return (
    <aside
      aria-label="Draft notice"
      className={cn("flex gap-3 rounded-lg border border-warning/30 bg-warning-soft p-4 text-foreground", className)}
    >
      <FileWarningIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <div className="space-y-1">
        <p className="font-medium">{DRAFT_NOTICE_TITLE}</p>
        <p className="text-muted-foreground">
          This page describes how FORGE works today. It has not been reviewed by a lawyer yet and may change after that review.
        </p>
      </div>
    </aside>
  );
}
