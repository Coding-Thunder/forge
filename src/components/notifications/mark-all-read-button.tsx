"use client";

import { useTransition } from "react";
import { CheckCheckIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { markAllNotificationsReadAction } from "@/server/actions/notifications";

/** Marks every notification of the signed-in user read. Hidden in a support view, where nothing is marked read. */
export function MarkAllReadButton({ unreadCount }: { unreadCount: number }) {
  const { readOnly } = useViewer();
  const [pending, startTransition] = useTransition();
  if (readOnly) return null;

  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending || unreadCount === 0}
      aria-busy={pending || undefined}
      onClick={() =>
        startTransition(async () => {
          const result = await markAllNotificationsReadAction({});
          handleActionResult(result, {
            success: (data) => (data.updated === 1 ? "1 notification marked as read." : `${data.updated} notifications marked as read.`),
          });
        })
      }
    >
      {pending ? <Spinner data-icon="inline-start" aria-hidden /> : <CheckCheckIcon data-icon="inline-start" aria-hidden />}
      Mark all as read
    </Button>
  );
}
