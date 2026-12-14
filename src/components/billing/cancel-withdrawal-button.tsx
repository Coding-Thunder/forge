"use client";

import { useRouter } from "next/navigation";
import { handleActionResult } from "@/components/forms/action-feedback";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { cancelWithdrawalAction } from "@/server/actions/withdrawals";

/** Cancels the freelancer's own withdrawal request while FORGE has not acted on it yet. */
export function CancelWithdrawalButton({ withdrawalId, amount }: { withdrawalId: string; amount: number }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" size="sm" variant="ghost">
          Cancel request
        </Button>
      }
      title="Cancel this withdrawal request?"
      description={<p>The {formatMoney(amount)} becomes available to withdraw again. You can make a new request at any time.</p>}
      confirmLabel="Cancel request"
      cancelLabel="Keep request"
      destructive
      onConfirm={async () => {
        const result = await cancelWithdrawalAction({ withdrawalId });
        if (!handleActionResult(result)) return false;
        router.refresh();
        return true;
      }}
    />
  );
}
