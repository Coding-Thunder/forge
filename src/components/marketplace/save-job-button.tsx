"use client";

import { useState, useTransition } from "react";
import { BookmarkCheckIcon, BookmarkIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { saveJobAction, unsaveJobAction } from "@/server/actions/saved-jobs";

export interface SaveJobButtonProps {
  jobId: string;
  jobTitle: string;
  saved: boolean;
  /** `icon` for cards, `button` for the job page. */
  variant?: "icon" | "button";
  className?: string;
}

/**
 * Saves or unsaves a job for the signed-in freelancer, updating at once and
 * undoing the change when the server refuses. Hidden in support view.
 */
export function SaveJobButton({ jobId, jobTitle, saved: savedProp, variant = "icon", className }: SaveJobButtonProps) {
  const { readOnly } = useViewer();
  const [saved, setSaved] = useState(savedProp);
  const [syncedProp, setSyncedProp] = useState(savedProp);
  const [pending, startTransition] = useTransition();

  // Follow the server's value after a refresh.
  if (savedProp !== syncedProp) {
    setSyncedProp(savedProp);
    setSaved(savedProp);
  }

  if (readOnly) return null;

  const toggle = () => {
    const next = !saved;
    setSaved(next);
    startTransition(async () => {
      const result = next ? await saveJobAction({ jobId }) : await unsaveJobAction({ jobId });
      if (!handleActionResult(result)) setSaved(!next);
    });
  };

  const Icon = saved ? BookmarkCheckIcon : BookmarkIcon;
  const actionLabel = saved ? `Remove "${jobTitle}" from saved jobs` : `Save "${jobTitle}"`;

  if (variant === "button") {
    return (
      <Button
        type="button"
        variant="outline"
        onClick={toggle}
        disabled={pending}
        className={className}
      >
        <Icon data-icon="inline-start" aria-hidden className={cn(saved && "text-primary")} />
        {saved ? "Saved" : "Save job"}
      </Button>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={toggle}
          disabled={pending}
          aria-label={actionLabel}
          className={className}
        >
          <Icon aria-hidden className={cn(saved && "fill-primary/15 text-primary")} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{saved ? "Remove from saved jobs" : "Save job"}</TooltipContent>
    </Tooltip>
  );
}
