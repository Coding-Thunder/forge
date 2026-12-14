"use client";

import { useTransition } from "react";
import { BookmarkXIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { unsaveJobAction } from "@/server/actions/saved-jobs";

export interface UnsaveJobButtonProps {
  jobId: string;
  /** For the accessible name, e.g. the job title; omitted when the job is gone. */
  jobTitle?: string;
  className?: string;
}

/** Removes a saved job that can no longer be opened (the list refreshes afterwards). Hidden in support view. */
export function UnsaveJobButton({ jobId, jobTitle, className }: UnsaveJobButtonProps) {
  const { readOnly } = useViewer();
  const [pending, startTransition] = useTransition();
  if (readOnly) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      className={className}
      aria-label={jobTitle ? `Remove "${jobTitle}" from saved jobs` : undefined}
      onClick={() =>
        startTransition(async () => {
          handleActionResult(await unsaveJobAction({ jobId }));
        })
      }
    >
      <BookmarkXIcon data-icon="inline-start" aria-hidden />
      Remove
    </Button>
  );
}
