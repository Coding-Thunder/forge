import type { ContractStatus, ContractType, MilestonePaymentStatus, PaymentMode } from "@/lib/domain/enums";
import type { ContractTab } from "@/lib/validation/contracts";

/**
 * Contract wording shared by the project and contract pages (F5). Isomorphic.
 *
 * Money rules: FORGE never holds money in an off-platform contract, so those
 * payments read "Recorded as paid outside FORGE", never "paid through
 * FORGE". Demo contracts are simulated: their amounts carry "Simulated" and
 * are never described as paid or earned (docs/ARCHITECTURE.md §17).
 */

export const CONTRACT_TAB_LABELS: Record<ContractTab, string> = {
  offers: "Offers",
  active: "Active",
  completed: "Completed",
  closed: "Cancelled and declined",
};

export const SIMULATED = "Simulated";

/** Timeline titles for contract status changes. */
export const CONTRACT_EVENT_LABELS: Record<ContractStatus, string> = {
  PENDING_ACCEPTANCE: "Offer sent",
  ACTIVE: "Contract active",
  COMPLETED: "Contract completed",
  CANCELLED: "Contract cancelled",
  DECLINED: "Offer declined",
  DISPUTED: "Dispute opened",
};

/** Payment status of a milestone in words that never overstate what FORGE did. */
export function paymentStatusLabel(status: MilestonePaymentStatus, options: { isDemo: boolean }): string {
  if (options.isDemo) {
    switch (status) {
      case "UNPAID":
      case "PENDING":
        return "Simulated: no payment";
      case "PAID_ON_PLATFORM":
        return "Simulated payment through FORGE";
      case "RECORDED_OFF_PLATFORM":
        return "Simulated payment record";
      case "CONFIRMED_OFF_PLATFORM":
        return "Simulated record, receipt confirmed";
    }
  }
  switch (status) {
    case "UNPAID":
      return "Not paid yet";
    case "PENDING":
      return "Payment in progress";
    case "PAID_ON_PLATFORM":
      return "Paid through FORGE";
    case "RECORDED_OFF_PLATFORM":
      return "Recorded as paid outside FORGE";
    case "CONFIRMED_OFF_PLATFORM":
      return "Paid outside FORGE, receipt confirmed";
  }
}

/** How payments work on this contract. */
export function paymentModeNote(mode: PaymentMode, options: { isDemo: boolean }): string {
  if (options.isDemo) {
    return "This is a sample contract in FORGE's simulated marketplace. Its amounts are simulated and no money changes hands.";
  }
  return mode === "RAZORPAY"
    ? "The client pays each approved milestone through FORGE with Razorpay. The freelancer then requests a withdrawal from Earnings."
    : "You settle payments directly with each other, outside FORGE. The client records each payment here and the freelancer confirms receipt. FORGE does not process or hold this money.";
}

export function contractTypeNote(type: ContractType): string | null {
  return type === "HOURLY"
    ? "Hourly contract: the amount is the agreed hourly rate, and each milestone is a billing period with the amount for that period."
    : null;
}

export function amountLabel(type: ContractType): string {
  return type === "HOURLY" ? "Hourly rate" : "Contract total";
}

/** A starting point for the hire form's terms (the client edits it). */
export function termsTemplate(options: { jobTitle: string; freelancerName: string; type: ContractType }): string {
  const payment =
    options.type === "HOURLY"
      ? "The freelancer bills the agreed hourly rate. Each milestone is one billing period; the client approves the work and settles each period after approval."
      : "The work is split into the milestones below. The client reviews each submission, asks for changes or approves it, and settles each milestone after approval.";
  return [
    `${options.freelancerName} will deliver "${options.jobTitle}" as described in the job post and the proposal.`,
    payment,
    "Both sides keep project communication in FORGE messages. Either side can cancel with a reason; approved milestones stay payable.",
  ].join("\n\n");
}

export const DEMO_REVIEW_CAPTION = "Sample review";
