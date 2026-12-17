"use client";

import { RotateCcwIcon, Trash2Icon } from "lucide-react";
import { ReasonDialog } from "@/components/admin/reason-dialog";
import { Button } from "@/components/ui/button";
import { LIMITS } from "@/lib/domain/limits";
import { ADMIN_REASON_MIN } from "@/lib/validation/admin";
import { moderatePortfolioProjectSchema } from "@/lib/validation/portfolio-moderation";
import { moderatePortfolioProjectAction } from "@/server/actions/admin/portfolio";

/**
 * Remove or restore a freelancer's portfolio project with a reason (F8,
 * §17). Removal hides it from the profile and from proposals that included it.
 * Sample projects are moderated the same way; their freelancers are never told.
 */
export function PortfolioModerationActions({
  project,
}: {
  project: { id: string; title: string; removed: boolean; isDemo: boolean };
}) {
  const max = LIMITS.job.moderationReasonMax;
  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      {project.removed ? (
        <ReasonDialog
          trigger={
            <Button variant="ghost" size="sm">
              <RotateCcwIcon data-icon="inline-start" aria-hidden />
              Restore
            </Button>
          }
          title="Restore this project?"
          description={`"${project.title}" appears on the profile again${project.isDemo ? "." : ", and the freelancer is told."}`}
          confirmLabel="Restore project"
          minLength={ADMIN_REASON_MIN}
          maxLength={max}
          schema={moderatePortfolioProjectSchema}
          buildInput={(reason) => ({ projectId: project.id, action: "RESTORE" as const, reason })}
          action={moderatePortfolioProjectAction}
        />
      ) : (
        <ReasonDialog
          trigger={
            <Button variant="ghost" size="sm" className="text-destructive">
              <Trash2Icon data-icon="inline-start" aria-hidden />
              Remove
            </Button>
          }
          title="Remove this project?"
          description={
            project.isDemo
              ? `"${project.title}" is a sample project. It disappears from the profile and from proposals that included it. You can restore it later.`
              : `"${project.title}" disappears from the profile and from proposals that included it, and the freelancer gets a notification with the reason. You can restore it later.`
          }
          confirmLabel="Remove project"
          destructive
          reasonHint={project.isDemo ? undefined : "The freelancer sees this reason."}
          minLength={ADMIN_REASON_MIN}
          maxLength={max}
          schema={moderatePortfolioProjectSchema}
          buildInput={(reason) => ({ projectId: project.id, action: "REMOVE" as const, reason })}
          action={moderatePortfolioProjectAction}
        />
      )}
    </div>
  );
}
