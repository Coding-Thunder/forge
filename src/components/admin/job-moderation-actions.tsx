"use client";

import { FlagIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { ReasonDialog } from "@/components/admin/reason-dialog";
import { Button } from "@/components/ui/button";
import type { ModerationStatus } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { ADMIN_REASON_MIN, moderateJobSchema } from "@/lib/validation/admin";
import { moderateJobAction } from "@/server/actions/admin/jobs";

/**
 * Flag, remove or restore a job with a reason (F8). Removal tells the client
 * and hides the job from search. Sample jobs (§17) are moderated the same way;
 * their clients are never told.
 */
export function JobModerationActions({
  job,
}: {
  job: { id: string; title: string; moderationStatus: ModerationStatus; isDemo: boolean };
}) {
  const max = LIMITS.job.moderationReasonMax;
  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      {job.moderationStatus === "OK" ? (
        <ReasonDialog
          trigger={
            <Button variant="ghost" size="sm">
              <FlagIcon data-icon="inline-start" aria-hidden />
              Flag
            </Button>
          }
          title="Flag this job for review?"
          description={`"${job.title}" stays listed. Flagging marks it for the team to look at again.`}
          confirmLabel="Flag job"
          minLength={ADMIN_REASON_MIN}
          maxLength={max}
          schema={moderateJobSchema}
          buildInput={(reason) => ({ jobId: job.id, action: "FLAG" as const, reason })}
          action={moderateJobAction}
        />
      ) : null}
      {job.moderationStatus !== "REMOVED" ? (
        <ReasonDialog
          trigger={
            <Button variant="ghost" size="sm" className="text-destructive">
              <Trash2Icon data-icon="inline-start" aria-hidden />
              Remove
            </Button>
          }
          title="Remove this job?"
          description={
            job.isDemo
              ? `"${job.title}" is a sample listing. It disappears from search and public pages. You can restore it later.`
              : `"${job.title}" disappears from search and public pages, and the client gets a notification with the reason. You can restore it later.`
          }
          confirmLabel="Remove job"
          destructive
          reasonHint={job.isDemo ? undefined : "The client sees this reason."}
          minLength={ADMIN_REASON_MIN}
          maxLength={max}
          schema={moderateJobSchema}
          buildInput={(reason) => ({ jobId: job.id, action: "REMOVE" as const, reason })}
          action={moderateJobAction}
        />
      ) : null}
      {job.moderationStatus !== "OK" ? (
        <ReasonDialog
          trigger={
            <Button variant="ghost" size="sm">
              <RotateCcwIcon data-icon="inline-start" aria-hidden />
              {job.moderationStatus === "REMOVED" ? "Restore" : "Clear flag"}
            </Button>
          }
          title={job.moderationStatus === "REMOVED" ? "Restore this job?" : "Clear the flag?"}
          description={
            job.moderationStatus === "REMOVED"
              ? `"${job.title}" returns to search while it is open${job.isDemo ? "." : ", and the client is told."}`
              : `"${job.title}" goes back to normal.`
          }
          confirmLabel={job.moderationStatus === "REMOVED" ? "Restore job" : "Clear flag"}
          minLength={ADMIN_REASON_MIN}
          maxLength={max}
          schema={moderateJobSchema}
          buildInput={(reason) => ({ jobId: job.id, action: "RESTORE" as const, reason })}
          action={moderateJobAction}
        />
      ) : null}
    </div>
  );
}
