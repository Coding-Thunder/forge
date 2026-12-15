"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArchiveIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  SendIcon,
  Trash2Icon,
} from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { toRoute } from "@/components/layout/nav";
import { useViewer } from "@/components/layout/viewer-provider";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import type { JobStatus, ModerationStatus } from "@/lib/domain/enums";
import {
  closeJobAction,
  deleteDraftAction,
  pauseJobAction,
  publishJobAction,
  reopenJobAction,
} from "@/server/actions/jobs";

export interface JobStatusActionsJob {
  id: string;
  slug: string;
  title: string;
  status: JobStatus;
  moderationStatus: ModerationStatus;
  canEdit: boolean;
  canDelete: boolean;
}

export interface JobStatusActionsProps {
  job: JobStatusActionsJob;
  /** Room under the open-job limit (publishing and reopening need it). */
  canOpen: boolean;
  emailVerified: boolean;
  /** `buttons` for the job page header, `menu` for table rows. */
  variant?: "buttons" | "menu";
}

type SimpleAction = "publish" | "pause" | "reopen";

const SIMPLE_ACTIONS = {
  publish: publishJobAction,
  pause: pauseJobAction,
  reopen: reopenJobAction,
} as const;

/** Publish, pause, reopen, close, edit and delete for one of the client's jobs. */
export function JobStatusActions({ job, canOpen, emailVerified, variant = "buttons" }: JobStatusActionsProps) {
  const router = useRouter();
  const { viewer, readOnly } = useViewer();
  const [isPending, startTransition] = useTransition();
  const [running, setRunning] = useState<SimpleAction | null>(null);
  const [confirm, setConfirm] = useState<"close" | "delete" | null>(null);

  const removed = job.moderationStatus === "REMOVED";
  // Sample accounts are shared by every visitor, so they keep their drafts private (§17).
  const canPublish = job.status === "DRAFT" && !removed && !viewer?.isDemo;
  const canPause = job.status === "OPEN";
  const canReopen = (job.status === "PAUSED" || job.status === "CLOSED") && !removed;
  const canClose = job.status === "OPEN" || job.status === "PAUSED";
  const listed = !removed && (job.status === "OPEN" || job.status === "CLOSED" || job.status === "FILLED");
  const opening = !canOpen || !emailVerified;
  const openingHint = !emailVerified
    ? "Verify your email address first"
    : !canOpen
      ? "You have reached the open-job limit"
      : undefined;
  const disabled = readOnly || isPending;

  function run(action: SimpleAction) {
    startTransition(async () => {
      setRunning(action);
      const result = await SIMPLE_ACTIONS[action]({ jobId: job.id });
      setRunning(null);
      if (handleActionResult(result)) router.refresh();
    });
  }

  async function closeJob(): Promise<boolean> {
    const result = await closeJobAction({ jobId: job.id });
    if (!handleActionResult(result)) return false;
    router.refresh();
    return true;
  }

  async function deleteDraft(): Promise<boolean> {
    const result = await deleteDraftAction({ jobId: job.id });
    if (!handleActionResult(result)) return false;
    router.push(toRoute("/client/jobs?tab=drafts"));
    router.refresh();
    return true;
  }

  const dialogs = (
    <>
      <ConfirmDialog
        open={confirm === "close"}
        onOpenChange={(open) => setConfirm(open ? "close" : null)}
        title="Close this job?"
        description="It stops taking proposals and leaves search. Freelancers whose proposals are still under review are told. You can reopen it later."
        confirmLabel="Close job"
        onConfirm={closeJob}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(open) => setConfirm(open ? "delete" : null)}
        title="Delete this draft?"
        description={`"${job.title}" is deleted permanently. This can't be undone.`}
        confirmLabel="Delete draft"
        destructive
        onConfirm={deleteDraft}
      />
    </>
  );

  if (variant === "menu") {
    return (
      <>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Actions for ${job.title}`} disabled={isPending}>
              {isPending ? <Spinner aria-hidden /> : <EllipsisIcon aria-hidden />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem asChild>
              <Link href={toRoute(`/client/jobs/${job.id}`)}>View job</Link>
            </DropdownMenuItem>
            {job.canEdit ? (
              <DropdownMenuItem asChild>
                <Link href={toRoute(`/client/jobs/${job.id}/edit`)}>
                  <PencilIcon aria-hidden />
                  Edit
                </Link>
              </DropdownMenuItem>
            ) : null}
            {canPublish ? (
              <DropdownMenuItem disabled={disabled || opening} onSelect={() => run("publish")}>
                <SendIcon aria-hidden />
                Publish
              </DropdownMenuItem>
            ) : null}
            {canPause ? (
              <DropdownMenuItem disabled={disabled} onSelect={() => run("pause")}>
                <PauseIcon aria-hidden />
                Pause
              </DropdownMenuItem>
            ) : null}
            {canReopen ? (
              <DropdownMenuItem disabled={disabled || opening} onSelect={() => run("reopen")}>
                <PlayIcon aria-hidden />
                Reopen
              </DropdownMenuItem>
            ) : null}
            {canClose || job.canDelete ? <DropdownMenuSeparator /> : null}
            {canClose ? (
              <DropdownMenuItem disabled={disabled} onSelect={() => setConfirm("close")}>
                <ArchiveIcon aria-hidden />
                Close
              </DropdownMenuItem>
            ) : null}
            {job.canDelete ? (
              <DropdownMenuItem variant="destructive" disabled={disabled} onSelect={() => setConfirm("delete")}>
                <Trash2Icon aria-hidden />
                Delete draft
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        {dialogs}
      </>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {listed ? (
        <Button asChild variant="ghost">
          <Link href={toRoute(`/jobs/${job.slug}`)}>
            <ExternalLinkIcon data-icon="inline-start" aria-hidden />
            View listing
          </Link>
        </Button>
      ) : null}
      {job.canEdit ? (
        <Button asChild variant="outline">
          <Link href={toRoute(`/client/jobs/${job.id}/edit`)}>
            <PencilIcon data-icon="inline-start" aria-hidden />
            Edit
          </Link>
        </Button>
      ) : null}
      {canPause ? (
        <Button type="button" variant="outline" disabled={disabled} onClick={() => run("pause")}>
          {running === "pause" ? <Spinner data-icon="inline-start" aria-hidden /> : <PauseIcon data-icon="inline-start" aria-hidden />}
          Pause
        </Button>
      ) : null}
      {canClose ? (
        <Button type="button" variant="outline" disabled={disabled} onClick={() => setConfirm("close")}>
          <ArchiveIcon data-icon="inline-start" aria-hidden />
          Close
        </Button>
      ) : null}
      {job.canDelete ? (
        <Button type="button" variant="destructive" disabled={disabled} onClick={() => setConfirm("delete")}>
          <Trash2Icon data-icon="inline-start" aria-hidden />
          Delete draft
        </Button>
      ) : null}
      {canReopen ? (
        <Button type="button" disabled={disabled || opening} title={openingHint} onClick={() => run("reopen")}>
          {running === "reopen" ? <Spinner data-icon="inline-start" aria-hidden /> : <PlayIcon data-icon="inline-start" aria-hidden />}
          Reopen
        </Button>
      ) : null}
      {canPublish ? (
        <Button type="button" disabled={disabled || opening} title={openingHint} onClick={() => run("publish")}>
          {running === "publish" ? <Spinner data-icon="inline-start" aria-hidden /> : <SendIcon data-icon="inline-start" aria-hidden />}
          Publish
        </Button>
      ) : null}
      {dialogs}
    </div>
  );
}
