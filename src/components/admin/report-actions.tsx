"use client";

import { useTransition } from "react";
import { CheckCheckIcon, CheckIcon, XIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { ReasonDialog } from "@/components/admin/reason-dialog";
import { Button } from "@/components/ui/button";
import { LIMITS } from "@/lib/domain/limits";
import { ADMIN_REASON_MIN, handleReportSchema } from "@/lib/validation/admin";
import { handleReportAction, markContactHandledAction } from "@/server/actions/admin/reports";

/** Dismiss a report or mark it actioned, with a note (F8). */
export function ReportActions({ reportId }: { reportId: string }) {
  const max = LIMITS.report.resolutionNoteMax;
  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      <ReasonDialog
        trigger={
          <Button variant="ghost" size="sm">
            <CheckIcon data-icon="inline-start" aria-hidden />
            Mark actioned
          </Button>
        }
        title="Mark this report as actioned?"
        description="Use this after you have dealt with what was reported, for example by removing the job or suspending the account. The reporter is told it was reviewed."
        confirmLabel="Mark actioned"
        reasonLabel="What did you do?"
        field="note"
        minLength={ADMIN_REASON_MIN}
        maxLength={max}
        schema={handleReportSchema}
        buildInput={(note) => ({ reportId, outcome: "ACTIONED" as const, note })}
        action={handleReportAction}
      />
      <ReasonDialog
        trigger={
          <Button variant="ghost" size="sm">
            <XIcon data-icon="inline-start" aria-hidden />
            Dismiss
          </Button>
        }
        title="Dismiss this report?"
        description="Nothing changes for the reported content. The reporter is told it was reviewed."
        confirmLabel="Dismiss report"
        reasonLabel="Why no action is needed"
        field="note"
        minLength={ADMIN_REASON_MIN}
        maxLength={max}
        schema={handleReportSchema}
        buildInput={(note) => ({ reportId, outcome: "DISMISSED" as const, note })}
        action={handleReportAction}
      />
    </div>
  );
}

export function MarkContactHandledButton({ messageId }: { messageId: string }) {
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          handleActionResult(await markContactHandledAction({ messageId }));
        })
      }
    >
      <CheckCheckIcon data-icon="inline-start" aria-hidden />
      Mark handled
    </Button>
  );
}
