"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BanknoteIcon, CheckCheckIcon, CheckIcon, PlayIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { MilestonePayButton } from "@/components/billing/milestone-pay-button";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { ContractStatus, ContractType, PaymentMode } from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import { APPROVAL_FEEDBACK_MAX, PAYMENT_REFERENCE_MAX, REVISION_NOTE_MAX, REVISION_NOTE_MIN } from "@/lib/validation/milestones";
import {
  approveMilestoneAction,
  cancelMilestoneAction,
  confirmPaymentAction,
  recordPaymentAction,
  requestChangesAction,
  startMilestoneAction,
} from "@/server/actions/milestones";
import type { ContractPartyRole, MilestoneDTO } from "@/server/services/contracts/types";
import { MilestoneFormDialog } from "./milestone-form-dialog";
import { SubmitWorkDialog } from "./submit-work-dialog";

/** Contract statuses in which approved work can still be settled (mirrors the milestone service). */
const OFF_PLATFORM_PAYABLE: readonly ContractStatus[] = ["ACTIVE", "COMPLETED", "CANCELLED"];
/** Contract statuses in which Razorpay checkout accepts an approved milestone's payment (F7; mirrors createMilestonePaymentOrder). */
const RAZORPAY_PAYABLE: readonly ContractStatus[] = ["ACTIVE", "COMPLETED", "CANCELLED"];

function StartMilestoneButton({ milestoneId, title }: { milestoneId: string; title: string }) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={readOnly || isPending}
      aria-label={`Start work on ${title}`}
      onClick={() =>
        startTransition(async () => {
          if (handleActionResult(await startMilestoneAction({ milestoneId }))) router.refresh();
        })
      }
    >
      {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : <PlayIcon data-icon="inline-start" aria-hidden />}
      Start work
    </Button>
  );
}

function ApproveMilestoneButton({
  milestone,
  freelancerName,
  paymentMode,
  isDemo,
}: {
  milestone: MilestoneDTO;
  freelancerName: string;
  paymentMode: PaymentMode;
  isDemo: boolean;
}) {
  const router = useRouter();
  const fieldId = useId();
  const [feedback, setFeedback] = useState("");
  const next = isDemo
    ? "This is a sample contract, so any payment for it is simulated."
    : paymentMode === "RAZORPAY"
      ? "You then pay the milestone through FORGE."
      : `You then pay ${freelancerName} directly and record the payment here.`;

  async function approve(): Promise<boolean> {
    const result = await approveMilestoneAction({ milestoneId: milestone.id, feedback: feedback.trim() || null });
    if (!handleActionResult(result)) return false;
    setFeedback("");
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" size="sm" aria-label={`Approve ${milestone.title}`}>
          <CheckIcon data-icon="inline-start" aria-hidden />
          Approve
        </Button>
      }
      title="Approve this milestone?"
      description={`You accept the work on "${milestone.title}" (${formatMoney(milestone.amount)}). ${next}`}
      confirmLabel="Approve milestone"
      confirmDisabled={feedback.length > APPROVAL_FEEDBACK_MAX}
      onConfirm={approve}
    >
      <div className="space-y-1.5">
        <Label htmlFor={fieldId}>
          Feedback for {freelancerName} <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea id={fieldId} value={feedback} rows={3} maxLength={APPROVAL_FEEDBACK_MAX} onChange={(event) => setFeedback(event.target.value)} />
      </div>
    </ConfirmDialog>
  );
}

function RequestChangesButton({ milestone, freelancerName }: { milestone: MilestoneDTO; freelancerName: string }) {
  const router = useRouter();
  const fieldId = useId();
  const hintId = useId();
  const [note, setNote] = useState("");
  const length = note.trim().length;

  async function send(): Promise<boolean> {
    const result = await requestChangesAction({ milestoneId: milestone.id, note });
    if (!handleActionResult(result)) return false;
    setNote("");
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" size="sm" variant="outline" aria-label={`Request changes to ${milestone.title}`}>
          <RotateCcwIcon data-icon="inline-start" aria-hidden />
          Request changes
        </Button>
      }
      title="Request changes"
      description={`"${milestone.title}" goes back to ${freelancerName} with your notes. They submit it again when the changes are done.`}
      confirmLabel="Send request"
      confirmDisabled={length < REVISION_NOTE_MIN || note.length > REVISION_NOTE_MAX}
      onConfirm={send}
    >
      <div className="space-y-1.5">
        <Label htmlFor={fieldId}>What needs to change</Label>
        <Textarea
          id={fieldId}
          value={note}
          rows={4}
          maxLength={REVISION_NOTE_MAX}
          aria-describedby={hintId}
          onChange={(event) => setNote(event.target.value)}
        />
        <p id={hintId} className="type-caption text-muted-foreground">
          {length < REVISION_NOTE_MIN ? `At least ${REVISION_NOTE_MIN} characters.` : `${note.length} of ${REVISION_NOTE_MAX} characters.`}
        </p>
      </div>
    </ConfirmDialog>
  );
}

function CancelMilestoneButton({
  milestone,
  contractType,
  freelancerName,
}: {
  milestone: MilestoneDTO;
  contractType: ContractType;
  freelancerName: string;
}) {
  const router = useRouter();

  async function cancel(): Promise<boolean> {
    const result = await cancelMilestoneAction({ milestoneId: milestone.id });
    if (!handleActionResult(result)) return false;
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" size="sm" variant="ghost" aria-label={`Cancel ${milestone.title}`}>
          <XIcon data-icon="inline-start" aria-hidden />
          Cancel
        </Button>
      }
      title="Cancel this milestone?"
      description={
        contractType === "FIXED"
          ? `"${milestone.title}" is removed from the plan and the contract total goes down by ${formatMoney(milestone.amount)}. ${freelancerName} is told.`
          : `"${milestone.title}" is removed from the plan. ${freelancerName} is told.`
      }
      confirmLabel="Cancel milestone"
      cancelLabel="Keep milestone"
      destructive
      onConfirm={cancel}
    />
  );
}

function RecordPaymentButton({ milestone, freelancerName, isDemo }: { milestone: MilestoneDTO; freelancerName: string; isDemo: boolean }) {
  const router = useRouter();
  const fieldId = useId();
  const [reference, setReference] = useState("");

  async function record(): Promise<boolean> {
    const result = await recordPaymentAction({ milestoneId: milestone.id, reference: reference.trim() || null });
    if (!handleActionResult(result)) return false;
    setReference("");
    router.refresh();
    return true;
  }

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" size="sm" aria-label={`Record payment for ${milestone.title}`}>
          <BanknoteIcon data-icon="inline-start" aria-hidden />
          Record payment
        </Button>
      }
      title="Record a payment made outside FORGE"
      description={
        isDemo
          ? `This is a sample contract: the record is simulated and no money changes hands.`
          : `Record that you paid ${freelancerName} ${formatMoney(milestone.amount)} for "${milestone.title}" directly, outside FORGE. FORGE does not process or verify this payment. ${freelancerName} is asked to confirm receipt.`
      }
      confirmLabel="Record payment"
      confirmDisabled={reference.length > PAYMENT_REFERENCE_MAX}
      onConfirm={record}
    >
      <div className="space-y-1.5">
        <Label htmlFor={fieldId}>
          Payment reference <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Input
          id={fieldId}
          value={reference}
          maxLength={PAYMENT_REFERENCE_MAX}
          autoComplete="off"
          placeholder="UPI or bank transfer reference"
          onChange={(event) => setReference(event.target.value)}
        />
      </div>
    </ConfirmDialog>
  );
}

function ConfirmPaymentButton({ milestone, clientName, isDemo }: { milestone: MilestoneDTO; clientName: string; isDemo: boolean }) {
  const router = useRouter();

  async function confirm(): Promise<boolean> {
    const result = await confirmPaymentAction({ milestoneId: milestone.id });
    if (!handleActionResult(result)) return false;
    router.refresh();
    return true;
  }

  const reference = milestone.payment.reference ? ` Reference: ${milestone.payment.reference}.` : "";
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" size="sm" aria-label={`Confirm payment received for ${milestone.title}`}>
          <CheckCheckIcon data-icon="inline-start" aria-hidden />
          Confirm receipt
        </Button>
      }
      title="Confirm you received this payment?"
      description={
        isDemo
          ? "This is a sample contract: the record is simulated and no money changes hands."
          : `${clientName} recorded ${formatMoney(milestone.amount)} for "${milestone.title}" as paid outside FORGE.${reference} Confirm only once the money has reached you.`
      }
      confirmLabel="Confirm receipt"
      onConfirm={confirm}
    />
  );
}

export interface MilestoneActionsProps {
  milestone: MilestoneDTO;
  party: ContractPartyRole;
  contract: { id: string; status: ContractStatus; type: ContractType; paymentMode: PaymentMode; isDemo: boolean };
  clientName: string;
  freelancerName: string;
  /** Razorpay checkout is open on this server. */
  paymentsConfigured: boolean;
}

/**
 * The buttons for one milestone, for the viewer's side of the contract:
 * freelancers start, submit and confirm payments; clients review, edit,
 * cancel and settle. Renders nothing when no action is open.
 */
export function MilestoneActions({ milestone, party, contract, clientName, freelancerName, paymentsConfigured }: MilestoneActionsProps) {
  const active = contract.status === "ACTIVE";
  const { status } = milestone;
  const payment = milestone.payment.status;
  const controls: ReactNode[] = [];
  let note: string | null = null;

  if (party === "FREELANCER") {
    if (active && status === "PENDING") {
      controls.push(<StartMilestoneButton key="start" milestoneId={milestone.id} title={milestone.title} />);
    }
    if (active && (status === "IN_PROGRESS" || status === "CHANGES_REQUESTED")) {
      controls.push(
        <SubmitWorkDialog
          key="submit"
          milestoneId={milestone.id}
          milestoneTitle={milestone.title}
          clientName={clientName}
          changeRequest={status === "CHANGES_REQUESTED" ? (milestone.revisions.at(-1)?.note ?? null) : null}
        />,
      );
    }
    if (
      status === "APPROVED" &&
      payment === "RECORDED_OFF_PLATFORM" &&
      contract.paymentMode === "OFF_PLATFORM" &&
      OFF_PLATFORM_PAYABLE.includes(contract.status)
    ) {
      controls.push(<ConfirmPaymentButton key="confirm" milestone={milestone} clientName={clientName} isDemo={contract.isDemo} />);
    }
  } else {
    if (active && status === "SUBMITTED") {
      controls.push(
        <ApproveMilestoneButton
          key="approve"
          milestone={milestone}
          freelancerName={freelancerName}
          paymentMode={contract.paymentMode}
          isDemo={contract.isDemo}
        />,
        <RequestChangesButton key="changes" milestone={milestone} freelancerName={freelancerName} />,
      );
    }
    if (active && status === "PENDING") {
      controls.push(
        <MilestoneFormDialog
          key="edit"
          contractId={contract.id}
          contractType={contract.type}
          freelancerName={freelancerName}
          milestone={{ id: milestone.id, title: milestone.title, description: milestone.description, amount: milestone.amount, dueDate: milestone.dueDate }}
        />,
        <CancelMilestoneButton key="cancel" milestone={milestone} contractType={contract.type} freelancerName={freelancerName} />,
      );
    }
    const unpaid = status === "APPROVED" && (payment === "UNPAID" || payment === "PENDING");
    if (unpaid && contract.paymentMode === "OFF_PLATFORM" && payment === "UNPAID" && OFF_PLATFORM_PAYABLE.includes(contract.status)) {
      controls.push(<RecordPaymentButton key="record" milestone={milestone} freelancerName={freelancerName} isDemo={contract.isDemo} />);
    }
    if (unpaid && contract.paymentMode === "RAZORPAY") {
      if (contract.isDemo) {
        note = "This is a sample contract in FORGE's simulated marketplace, so it can't receive payments.";
      } else if (milestone.payment.checkoutPending) {
        note = "Razorpay is confirming a payment for this milestone. You do not need to pay again.";
      } else if (RAZORPAY_PAYABLE.includes(contract.status)) {
        controls.push(
          <MilestonePayButton key="pay" milestoneId={milestone.id} amount={milestone.amount} disabled={!paymentsConfigured} />,
        );
        if (!paymentsConfigured) note = "Payments through FORGE are not available right now. Try again later.";
        else if (contract.status === "CANCELLED") {
          note = "The contract is cancelled, but approved milestones can still be paid through FORGE.";
        }
      }
    }
  }

  if (controls.length === 0 && !note) return null;
  return (
    <div className="flex flex-col gap-2 sm:items-end">
      {controls.length > 0 ? <div className="flex flex-wrap items-center gap-2 sm:justify-end">{controls}</div> : null}
      {note ? <p className="type-caption text-muted-foreground sm:text-right">{note}</p> : null}
    </div>
  );
}
