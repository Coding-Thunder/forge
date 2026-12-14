"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2Icon, CircleCheckBigIcon, Undo2Icon, XCircleIcon, XIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { PaymentMode } from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import {
  CANCELLATION_REASON_MAX,
  CANCELLATION_REASON_MIN,
  OFFER_REASON_MAX,
  OFFER_REASON_MIN,
} from "@/lib/validation/contracts";
import {
  acceptOfferAction,
  cancelContractAction,
  completeContractAction,
  declineOfferAction,
  withdrawOfferAction,
} from "@/server/actions/contracts";
import type { ContractPartyRole } from "@/server/services/contracts/types";

/** A required reason in a confirmation dialog, with its length hint. */
function ReasonField({
  label,
  value,
  onChange,
  min,
  max,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  placeholder?: string;
}) {
  const fieldId = useId();
  const hintId = useId();
  const length = value.trim().length;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={fieldId}>{label}</Label>
      <Textarea
        id={fieldId}
        value={value}
        rows={3}
        maxLength={max}
        placeholder={placeholder}
        aria-describedby={hintId}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={hintId} className="type-caption text-muted-foreground">
        {length < min ? `At least ${min} characters.` : `${value.length} of ${max} characters.`}
      </p>
    </div>
  );
}

function reasonOk(value: string, min: number, max: number): boolean {
  return value.trim().length >= min && value.length <= max;
}

export function AcceptOfferButton({ contractId, clientName }: { contractId: string; clientName: string }) {
  const router = useRouter();

  async function accept(): Promise<boolean> {
    const result = await acceptOfferAction({ contractId });
    if (!handleActionResult(result)) return false;
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button">
          <CheckCircle2Icon data-icon="inline-start" aria-hidden />
          Accept offer
        </Button>
      }
      title="Accept this offer?"
      description={`The contract becomes active with the terms, amount and milestones shown on this page. ${clientName} is told, and you can start the first milestone.`}
      confirmLabel="Accept offer"
      onConfirm={accept}
    />
  );
}

export function DeclineOfferButton({ contractId, clientName }: { contractId: string; clientName: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");

  async function decline(): Promise<boolean> {
    const result = await declineOfferAction({ contractId, reason });
    if (!handleActionResult(result)) return false;
    setReason("");
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline">
          <XCircleIcon data-icon="inline-start" aria-hidden />
          Decline
        </Button>
      }
      title="Decline this offer?"
      description={`${clientName} sees your reason. Your proposal goes back to their shortlist, so they can send a new offer.`}
      confirmLabel="Decline offer"
      destructive
      confirmDisabled={!reasonOk(reason, OFFER_REASON_MIN, OFFER_REASON_MAX)}
      onConfirm={decline}
    >
      <ReasonField
        label="Reason"
        value={reason}
        onChange={setReason}
        min={OFFER_REASON_MIN}
        max={OFFER_REASON_MAX}
        placeholder="For example, the timeline does not work for me."
      />
    </ConfirmDialog>
  );
}

export function WithdrawOfferButton({ contractId, freelancerName }: { contractId: string; freelancerName: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");

  async function withdraw(): Promise<boolean> {
    const result = await withdrawOfferAction({ contractId, reason });
    if (!handleActionResult(result)) return false;
    setReason("");
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline">
          <Undo2Icon data-icon="inline-start" aria-hidden />
          Withdraw offer
        </Button>
      }
      title="Withdraw this offer?"
      description={`${freelancerName} is told and sees your reason. Their proposal goes back to your shortlist.`}
      confirmLabel="Withdraw offer"
      cancelLabel="Keep offer"
      destructive
      confirmDisabled={!reasonOk(reason, OFFER_REASON_MIN, OFFER_REASON_MAX)}
      onConfirm={withdraw}
    >
      <ReasonField label="Reason" value={reason} onChange={setReason} min={OFFER_REASON_MIN} max={OFFER_REASON_MAX} />
    </ConfirmDialog>
  );
}

export function CompleteContractButton({ contractId, freelancerName }: { contractId: string; freelancerName: string }) {
  const router = useRouter();

  async function complete(): Promise<boolean> {
    const result = await completeContractAction({ contractId });
    if (!handleActionResult(result)) return false;
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button">
          <CircleCheckBigIcon data-icon="inline-start" aria-hidden />
          Complete contract
        </Button>
      }
      title="Complete this contract?"
      description={`The work is finished and the contract closes. ${freelancerName} is told, and each of you can then leave a review. A completed contract cannot be reopened.`}
      confirmLabel="Complete contract"
      onConfirm={complete}
    />
  );
}

export interface CancelContractButtonProps {
  contractId: string;
  party: ContractPartyRole;
  otherPartyName: string;
  paymentMode: PaymentMode;
  isDemo: boolean;
  /** Approved milestones with no payment yet (paise). */
  approvedUnpaid: number;
}

/** Ends an active contract early, with a reason the other party sees. */
export function CancelContractButton({ contractId, party, otherPartyName, paymentMode, isDemo, approvedUnpaid }: CancelContractButtonProps) {
  const router = useRouter();
  const [reason, setReason] = useState("");

  async function cancel(): Promise<boolean> {
    const result = await cancelContractAction({ contractId, reason });
    if (!handleActionResult(result)) return false;
    setReason("");
    router.refresh();
    return true;
  }

  let unpaidWarning: string | null = null;
  if (approvedUnpaid > 0 && !isDemo) {
    const amount = formatMoney(approvedUnpaid);
    if (paymentMode === "RAZORPAY") {
      unpaidWarning =
        party === "CLIENT"
          ? `Approved milestones worth ${amount} are not paid yet. Cancelling does not cancel them: you can still pay them through FORGE after the contract is cancelled. Nothing else on this contract can be paid.`
          : `${otherPartyName} has not paid approved milestones worth ${amount} yet. Cancelling does not cancel them: ${otherPartyName} can still pay them through FORGE after the contract is cancelled. Nothing else on this contract can be paid.`;
    } else {
      unpaidWarning =
        party === "CLIENT"
          ? `Approved milestones worth ${amount} are not settled yet. Cancelling does not cancel them: pay ${otherPartyName} and record the payments here.`
          : `${otherPartyName} has not recorded payment for approved milestones worth ${amount} yet. They can still record those payments after the contract is cancelled.`;
    }
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="ghost" className="text-destructive hover:text-destructive">
          <XIcon data-icon="inline-start" aria-hidden />
          Cancel contract
        </Button>
      }
      title="Cancel this contract?"
      description={`The contract ends now and milestones that are not approved are cancelled. ${otherPartyName} is told and sees your reason. This cannot be undone.`}
      confirmLabel="Cancel contract"
      cancelLabel="Keep contract"
      destructive
      confirmDisabled={!reasonOk(reason, CANCELLATION_REASON_MIN, CANCELLATION_REASON_MAX)}
      onConfirm={cancel}
      className="sm:max-w-lg"
    >
      {unpaidWarning ? (
        <Alert variant="warning">
          <AlertDescription>{unpaidWarning}</AlertDescription>
        </Alert>
      ) : null}
      <ReasonField
        label="Reason"
        value={reason}
        onChange={setReason}
        min={CANCELLATION_REASON_MIN}
        max={CANCELLATION_REASON_MAX}
      />
    </ConfirmDialog>
  );
}
