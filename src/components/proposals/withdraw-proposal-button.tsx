"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Undo2Icon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { WITHDRAW_REASON_MAX } from "@/lib/validation/proposals";
import { withdrawProposalAction } from "@/server/actions/proposals";

export interface WithdrawProposalButtonProps {
  proposalId: string;
  jobTitle: string;
  size?: "default" | "sm";
  variant?: "outline" | "ghost";
}

/** Withdraws a proposal under review, with an optional reason for the client. */
export function WithdrawProposalButton({ proposalId, jobTitle, size = "default", variant = "outline" }: WithdrawProposalButtonProps) {
  const router = useRouter();
  const reasonId = useId();
  const [reason, setReason] = useState("");

  async function withdraw(): Promise<boolean> {
    const result = await withdrawProposalAction({ proposalId, reason: reason.trim() || null });
    if (!handleActionResult(result)) return false;
    setReason("");
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" size={size} variant={variant}>
          <Undo2Icon data-icon="inline-start" aria-hidden />
          Withdraw
        </Button>
      }
      title="Withdraw this proposal?"
      description={`The client of "${jobTitle}" is told. While the job is open you can apply again later, and that counts as a new proposal this month.`}
      confirmLabel="Withdraw proposal"
      destructive
      confirmDisabled={reason.length > WITHDRAW_REASON_MAX}
      onConfirm={withdraw}
    >
      <div className="space-y-1.5">
        <Label htmlFor={reasonId}>
          Reason <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea
          id={reasonId}
          value={reason}
          rows={3}
          maxLength={WITHDRAW_REASON_MAX}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Shared with the client."
        />
      </div>
    </ConfirmDialog>
  );
}
