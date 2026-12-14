"use client";

import { useRouter } from "next/navigation";
import { Trash2Icon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { pluralize } from "@/lib/format";
import { resetDemoDataAction } from "@/server/actions/demo";
import { RESET_CONFIRMATION_TEXT } from "@/lib/validation/demo";

/** Deletes every demo record after the admin types the confirmation text. */
export function ResetDemoButton({ total, disabled }: { total: number; disabled: boolean }) {
  const router = useRouter();
  const { readOnly } = useViewer();

  async function reset(): Promise<boolean> {
    const result = await resetDemoDataAction({ confirmation: RESET_CONFIRMATION_TEXT });
    if (!handleActionResult(result)) return false;
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="destructive" disabled={disabled || readOnly}>
          <Trash2Icon data-icon="inline-start" aria-hidden />
          Reset demo data
        </Button>
      }
      destructive
      title="Reset demo data?"
      description={
        <div className="space-y-2">
          <p>
            This permanently deletes {pluralize(total, "demo record")}, the sessions and uploaded files of demo accounts, and real
            members&apos; saved jobs and notifications that point at demo records.
          </p>
          <p>Real accounts, jobs, payments and every other real record stay as they are. The batch history is kept.</p>
        </div>
      }
      confirmLabel="Reset demo data"
      confirmText={RESET_CONFIRMATION_TEXT}
      onConfirm={reset}
    />
  );
}
