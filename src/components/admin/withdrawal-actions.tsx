"use client";

import { useState, useTransition } from "react";
import { BanknoteIcon, CheckIcon, KeyRoundIcon, XIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { ReasonDialog } from "@/components/admin/reason-dialog";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WITHDRAWAL_METHOD_LABELS, type WithdrawalStatus } from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import { processWithdrawalSchema } from "@/lib/validation/payments";
import { processWithdrawalAction, viewPayoutDetailsAction } from "@/server/actions/admin/payments";
import type { PayoutDetailsDTO } from "@/server/services/billing/types";

/**
 * Withdrawal queue controls (F8 → F7's processWithdrawal). FORGE never pays
 * out automatically: an admin approves, pays outside FORGE, then marks it
 * paid with the reference. Full payout details are for super admins only.
 */
export function WithdrawalActions({
  withdrawal,
  canViewPayoutDetails,
}: {
  withdrawal: { id: string; status: WithdrawalStatus; amount: number; freelancerName: string };
  canViewPayoutDetails: boolean;
}) {
  const [details, setDetails] = useState<PayoutDetailsDTO | null>(null);
  const [isPending, startTransition] = useTransition();
  const open = withdrawal.status === "REQUESTED" || withdrawal.status === "APPROVED";
  const amount = formatMoney(withdrawal.amount);

  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      {withdrawal.status === "REQUESTED" ? (
        <ConfirmDialog
          trigger={
            <Button variant="ghost" size="sm">
              <CheckIcon data-icon="inline-start" aria-hidden />
              Approve
            </Button>
          }
          title={`Approve ${amount} for ${withdrawal.freelancerName}?`}
          description="Approving does not move money. Pay it out yourself, then mark it paid with the transfer reference."
          confirmLabel="Approve"
          onConfirm={async () => {
            const result = await processWithdrawalAction({ withdrawalId: withdrawal.id, action: "APPROVE" });
            return handleActionResult(result);
          }}
        />
      ) : null}
      {open ? (
        <ReasonDialog
          trigger={
            <Button variant="ghost" size="sm">
              <BanknoteIcon data-icon="inline-start" aria-hidden />
              Mark paid
            </Button>
          }
          title={`Mark ${amount} as paid?`}
          description="Only after the money has reached the freelancer. The reference is shown to them."
          confirmLabel="Mark as paid"
          reasonLabel="Payout reference (UTR or transfer id)"
          reasonHint="At least 2 characters."
          field="reference"
          minLength={2}
          maxLength={200}
          schema={processWithdrawalSchema}
          buildInput={(reference) => ({ withdrawalId: withdrawal.id, action: "MARK_PAID" as const, reference })}
          action={processWithdrawalAction}
        />
      ) : null}
      {open ? (
        <ReasonDialog
          trigger={
            <Button variant="ghost" size="sm" className="text-destructive">
              <XIcon data-icon="inline-start" aria-hidden />
              Reject
            </Button>
          }
          title={`Reject the ${amount} withdrawal?`}
          description="The freelancer is told why and the amount stays in their balance."
          confirmLabel="Reject request"
          destructive
          reasonHint="The freelancer sees this reason."
          minLength={3}
          maxLength={500}
          schema={processWithdrawalSchema}
          buildInput={(reason) => ({ withdrawalId: withdrawal.id, action: "REJECT" as const, reason })}
          action={processWithdrawalAction}
        />
      ) : null}
      {canViewPayoutDetails && open ? (
        <Button
          variant="ghost"
          size="sm"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              const result = await viewPayoutDetailsAction({ withdrawalId: withdrawal.id });
              if (handleActionResult(result, { success: false })) setDetails(result.data);
            })
          }
        >
          <KeyRoundIcon data-icon="inline-start" aria-hidden />
          Payout details
        </Button>
      ) : null}
      <Dialog open={details !== null} onOpenChange={(next) => (next ? null : setDetails(null))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Payout details</DialogTitle>
            <DialogDescription>Viewing these is recorded in the audit log. Do not copy them anywhere else.</DialogDescription>
          </DialogHeader>
          {details ? (
            <KeyValueList
              items={[
                { label: "Method", value: WITHDRAWAL_METHOD_LABELS[details.method] },
                { label: "UPI ID", value: details.upiId },
                { label: "Account name", value: details.accountName },
                { label: "Account number", value: details.accountNumber },
                { label: "IFSC", value: details.ifsc },
              ]}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
