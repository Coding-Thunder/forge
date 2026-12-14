import type {
  Currency,
  InvoiceEnvironment,
  InvoiceStatus,
  MilestonePaymentStatus,
  PaymentEnvironment,
  SubscriptionPlan,
  TransactionKind,
  TransactionStatus,
  WithdrawalMethod,
  WithdrawalStatus,
} from "@/lib/domain/enums";
import type { RazorpayState } from "@/lib/env";
import type { Membership } from "@/server/billing/entitlements";

/**
 * Billing and payment DTOs (docs/ARCHITECTURE.md §22, F7). Plain and
 * serializable, so client components may import these types. Amounts are
 * integer paise; dates are ISO strings.
 */

/** What the browser needs to open Razorpay Checkout for an order the server created. */
export interface CheckoutOrderDTO {
  /** FORGE transaction id (also the Razorpay order receipt). */
  transactionId: string;
  orderId: string;
  keyId: string;
  /** Paise, exactly the order amount. */
  amount: number;
  currency: Currency;
  /** Merchant name shown in Checkout. */
  name: string;
  description: string;
  prefill: { name: string; email: string };
  /** Checkout script URL (Razorpay's, or the test simulator's). */
  checkoutUrl: string;
  /** Razorpay test keys (for logs and tests; never shown to members). */
  testMode: boolean;
}

export interface PlanOptionDTO {
  plan: SubscriptionPlan;
  /** What this purchase costs now, paise (the introductory price when it applies). */
  price: number;
  /** The plan's regular price, paise. */
  regularPrice: number;
  introApplies: boolean;
  /** Introductory monthly payments left for this account. */
  introPeriodsLeft: number;
  /** "1 month" or "12 months". */
  periodLabel: string;
  /** Paise per month for this purchase. */
  perMonthEquivalent: number;
  /** Paise saved against 12 regular monthly payments (annual only, null otherwise or when there is no saving). */
  annualSavings: number | null;
}

export interface MembershipHistoryItemDTO {
  transactionId: string;
  amount: number;
  status: TransactionStatus;
  createdAt: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  plan: SubscriptionPlan | null;
  environment: PaymentEnvironment;
  failureReason: string | null;
}

/** Whether new checkouts can start, and the plain-language reason when they cannot. */
export interface CheckoutAvailabilityDTO {
  state: RazorpayState;
  open: boolean;
  /** Shown instead of the purchase buttons when checkout is closed. */
  message: string | null;
}

export interface RenewalWindowDTO {
  /** A new period can be bought now (no active period, or it ends within the renewal window). */
  allowed: boolean;
  /** ISO date from which an active member can buy the next period (null when allowed now). */
  opensAt: string | null;
}

export interface MembershipOverviewDTO {
  membership: Membership;
  plans: PlanOptionDTO[];
  paymentsConfigured: boolean;
  testMode: boolean;
  history: MembershipHistoryItemDTO[];
  checkout: CheckoutAvailabilityDTO;
  renewal: RenewalWindowDTO;
  /** Plan prices as charged (tax added when the settings do not include it), paise. */
  pricing: {
    currency: Currency;
    monthly: number;
    introMonthly: number;
    introPeriods: number;
    annual: number;
  };
  limits: { freelancerProposalsPerMonth: number; clientOpenJobs: number };
  tax: { ratePercent: number; included: boolean };
  /** Payments need a verified email address (receipts go there). */
  emailVerified: boolean;
  /** Demo accounts never pay. */
  isDemo: boolean;
  /** Latest checkout failure reason, when the latest checkout failed. */
  lastFailureReason: string | null;
}

export type CheckoutStatus = "PENDING" | "CAPTURED" | "FAILED";

export interface CheckoutStatusDTO {
  status: CheckoutStatus;
  membership: Membership;
  transactionId: string;
  transactionStatus: TransactionStatus;
  failureReason: string | null;
  amount: number;
  plan: SubscriptionPlan | null;
  createdAt: string;
  invoiceId: string | null;
  testMode: boolean;
  /** FAILED because the member started a newer checkout (no payment was made here). */
  superseded: boolean;
}

/** What closing Checkout left behind: a payment still being confirmed, a finished one, or nothing. */
export interface CheckoutInspectionDTO {
  outcome: "PAID" | "PENDING" | "NOT_PAID";
  transactionId: string;
}

export interface VerifiedPaymentDTO {
  status: "ACTIVE" | "PENDING";
  transactionId: string;
}

export interface MilestonePaymentResultDTO {
  status: "PAID" | "PENDING";
  transactionId: string;
}

export interface PaymentHistoryRowDTO {
  id: string;
  kind: TransactionKind;
  amount: number;
  currency: Currency;
  status: TransactionStatus;
  environment: PaymentEnvironment;
  description: string;
  createdAt: string;
  capturedAt: string | null;
  failureReason: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
}

export interface InvoiceLineItemDTO {
  description: string;
  quantity: number;
  unitAmount: number;
  amount: number;
}

export interface InvoiceDTO {
  id: string;
  number: string;
  status: InvoiceStatus;
  environment: InvoiceEnvironment;
  issuedAt: string;
  currency: Currency;
  lineItems: InvoiceLineItemDTO[];
  subtotal: number;
  tax: number;
  total: number;
  taxLabel: string | null;
  billingDetails: { name: string; email: string; companyName: string | null; gstin: string | null; address: string | null };
  seller: { name: string; address: string | null; gstin: string | null };
  payment: {
    transactionId: string;
    kind: TransactionKind;
    status: TransactionStatus;
    razorpayPaymentId: string | null;
    capturedAt: string | null;
  };
  userId: string;
  isDemo: boolean;
}

export interface InvoiceSummaryDTO {
  id: string;
  number: string;
  issuedAt: string;
  total: number;
  currency: Currency;
  status: InvoiceStatus;
  environment: InvoiceEnvironment;
  description: string;
}

export interface FreelancerEarningsSummary {
  paidOnPlatform: number;
  confirmedOffPlatform: number;
  awaitingConfirmation: number;
  approvedUnpaid: number;
  inReview: number;
  isDemo: boolean;
}

export interface ClientSpendingSummary {
  paidOnPlatform: number;
  recordedOffPlatform: number;
  approvedUnpaid: number;
  isDemo: boolean;
}

export interface FreelancerBalance {
  available: number;
  pending: number;
  withdrawn: number;
}

export interface ContractEarningsRowDTO {
  contractId: string;
  title: string;
  counterpartyName: string;
  paymentMode: "OFF_PLATFORM" | "RAZORPAY";
  contractStatus: string;
  paidOnPlatform: number;
  confirmedOffPlatform: number;
  awaitingConfirmation: number;
  approvedUnpaid: number;
  inReview: number;
  isDemo: boolean;
}

export interface UnpaidMilestoneDTO {
  milestoneId: string;
  milestoneTitle: string;
  amount: number;
  approvedAt: string | null;
  contractId: string;
  contractTitle: string;
  freelancerName: string;
  paymentMode: "OFF_PLATFORM" | "RAZORPAY";
  paymentStatus: MilestonePaymentStatus;
  /** A checkout for this milestone is open (CREATED or PENDING). */
  checkoutPending: boolean;
  isDemo: boolean;
}

export interface WithdrawalDTO {
  id: string;
  amount: number;
  status: WithdrawalStatus;
  method: WithdrawalMethod;
  payoutDetailsMasked: string;
  reference: string | null;
  rejectionReason: string | null;
  createdAt: string;
  processedAt: string | null;
  isDemo: boolean;
}

export interface PayoutDetailsDTO {
  withdrawalId: string;
  method: WithdrawalMethod;
  upiId: string | null;
  accountName: string | null;
  accountNumber: string | null;
  ifsc: string | null;
}
