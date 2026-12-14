"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheckIcon, CalendarXIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { formatDate } from "@/lib/format";
import { cancelMembershipAction, resumeMembershipAction } from "@/server/actions/billing";

export interface MembershipControlsProps {
  periodEnd: string;
  cancelAtPeriodEnd: boolean;
}

/**
 * Cancel (no renewal reminders, access until the paid period ends) or resume
 * a running membership. Nothing is ever charged automatically either way.
 */
export function MembershipControls({ periodEnd, cancelAtPeriodEnd }: MembershipControlsProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [isPending, startTransition] = useTransition();

  if (cancelAtPeriodEnd) {
    return (
      <Button
        type="button"
        variant="outline"
        disabled={readOnly || isPending}
        onClick={() =>
          startTransition(async () => {
            const result = await resumeMembershipAction({});
            if (handleActionResult(result)) router.refresh();
          })
        }
      >
        {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : <CalendarCheckIcon data-icon="inline-start" aria-hidden />}
        Keep my membership
      </Button>
    );
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" disabled={readOnly}>
          <CalendarXIcon data-icon="inline-start" aria-hidden />
          Cancel membership
        </Button>
      }
      title="Cancel your membership?"
      description={
        <p>
          You keep full access until {formatDate(periodEnd)}, the end of the period you paid for. We stop sending renewal reminders, and
          nothing is refunded or charged. You can undo this any time before that date.
        </p>
      }
      confirmLabel="Cancel membership"
      cancelLabel="Keep membership"
      destructive
      onConfirm={async () => {
        const result = await cancelMembershipAction({});
        if (!handleActionResult(result)) return false;
        router.refresh();
        return true;
      }}
    />
  );
}
