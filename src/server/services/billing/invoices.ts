import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { Currency, InvoiceEnvironment } from "@/lib/domain/enums";
import { can } from "@/server/auth/rbac";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toId, toIso, toIsoOrNull } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { NotFoundError } from "@/server/errors";
import { ClientProfileModel } from "@/server/models/client-profile";
import { InvoiceModel, type InvoiceAttrs } from "@/server/models/invoice";
import { TransactionModel, type TransactionAttrs } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { nextSequence } from "@/server/services/counters";
import { getPlatformSettings } from "@/server/services/settings";
import type { InvoiceDTO, InvoiceSummaryDTO } from "./types";

/**
 * Invoices (docs/ARCHITECTURE.md §21): issued only for captured payments,
 * inside the fulfilment transaction, numbered FORGE-YYYY-000001 from the
 * yearly sequence `invoice-YYYY` (Asia/Kolkata year of the payment). One
 * invoice per transaction (unique index), so a repeated fulfilment can never
 * issue a second one. The seller block is a snapshot of
 * `platformSettings.billing` at issue time.
 */

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

type LeanTransaction = LeanDocument<TransactionAttrs>;
type LeanInvoice = LeanDocument<InvoiceAttrs>;

export function invoiceYear(at: Date): number {
  return new Date(at.getTime() + IST_OFFSET_MS).getUTCFullYear();
}

export function formatInvoiceNumber(year: number, sequence: number): string {
  return `FORGE-${year}-${String(sequence).padStart(6, "0")}`;
}

function invoiceEnvironment(environment: TransactionAttrs["environment"]): InvoiceEnvironment {
  if (environment === "TEST" || environment === "LIVE") return environment;
  throw new Error("Invoices are issued only for Razorpay payments (TEST or LIVE).");
}

export interface IssueInvoiceInput {
  transaction: LeanTransaction;
  /** One line describing what was bought. */
  description: string;
  issuedAt: Date;
  subscriptionId?: Types.ObjectId | null;
  contractId?: Types.ObjectId | null;
  milestoneId?: Types.ObjectId | null;
}

/**
 * Issues the invoice for a captured transaction (or returns the existing one).
 * Call inside the fulfilment transaction with its session.
 */
export async function issueInvoice(input: IssueInvoiceInput, session: ClientSession | null): Promise<{ id: Types.ObjectId; number: string }> {
  const tx = input.transaction;
  const existing = await InvoiceModel.findOne({ transaction: tx._id }).select({ _id: 1, number: 1 }).session(session).lean();
  if (existing) return { id: existing._id, number: existing.number };

  const settings = await getPlatformSettings();
  const user = await UserModel.findById(tx.user).select({ fullName: 1, email: 1, role: 1 }).session(session).lean();
  if (!user) throw new Error("issueInvoice: the paying user does not exist");
  const profile =
    user.role === "CLIENT"
      ? await ClientProfileModel.findOne({ user: tx.user }).select({ companyName: 1 }).session(session).lean()
      : null;

  const breakdown = tx.breakdown ?? { subtotal: tx.amount, tax: 0, taxLabel: null };
  const subtotal = breakdown.subtotal;
  const tax = tx.amount - subtotal;
  const year = invoiceYear(input.issuedAt);
  const sequence = await nextSequence(`invoice-${year}`, session);
  const number = formatInvoiceNumber(year, sequence);

  const [invoice] = await InvoiceModel.create(
    [
      {
        number,
        user: tx.user,
        transaction: tx._id,
        subscription: input.subscriptionId ?? null,
        contract: input.contractId ?? null,
        milestone: input.milestoneId ?? null,
        lineItems: [{ description: input.description.slice(0, 200), quantity: 1, unitAmount: subtotal, amount: subtotal }],
        subtotal,
        tax,
        total: tx.amount,
        currency: tx.currency,
        taxLabel: tax > 0 ? (breakdown.taxLabel ?? "Tax") : null,
        billingDetails: {
          name: user.fullName,
          email: user.email,
          companyName: profile?.companyName ? profile.companyName : null,
          gstin: null,
          address: null,
        },
        seller: {
          name: settings.billing.sellerName,
          address: settings.billing.sellerAddress,
          gstin: settings.billing.gstin,
        },
        environment: invoiceEnvironment(tx.environment),
        issuedAt: input.issuedAt,
        status: "PAID",
        isDemo: false,
      },
    ],
    { session },
  );
  if (!invoice) throw new Error("issueInvoice: the invoice was not created");
  return { id: invoice._id, number };
}

function toInvoiceSummary(doc: LeanInvoice): InvoiceSummaryDTO {
  return {
    id: toId(doc._id),
    number: doc.number,
    issuedAt: toIso(doc.issuedAt),
    total: doc.total,
    currency: doc.currency,
    status: doc.status,
    environment: doc.environment,
    description: doc.lineItems[0]?.description ?? "",
  };
}

/** The user's invoices, newest first. */
export async function listInvoicesForUser(userId: string, limit = 50): Promise<InvoiceSummaryDTO[]> {
  if (!isObjectIdString(userId)) return [];
  await connectDB();
  const docs = await InvoiceModel.find({ user: userId }).sort({ issuedAt: -1 }).limit(limit).lean();
  return docs.map(toInvoiceSummary);
}

/**
 * One invoice for its owner, or for staff with `admin.payments.read`
 * (support view reads as the user it shows). Anyone else gets NotFound.
 */
export async function getInvoice(viewer: Viewer, invoiceId: string): Promise<InvoiceDTO> {
  if (!isObjectIdString(invoiceId)) throw new NotFoundError("Invoice not found.");
  await connectDB();
  const doc = await InvoiceModel.findById(invoiceId).lean();
  if (!doc) throw new NotFoundError("Invoice not found.");
  const isOwner = toId(doc.user) === viewer.id;
  if (!isOwner && !can(viewer.role, "admin.payments.read")) throw new NotFoundError("Invoice not found.");

  const tx = await TransactionModel.findById(doc.transaction)
    .select({ kind: 1, status: 1, razorpayPaymentId: 1, capturedAt: 1 })
    .lean();
  const currency: Currency = doc.currency;
  return {
    id: toId(doc._id),
    number: doc.number,
    status: doc.status,
    environment: doc.environment,
    issuedAt: toIso(doc.issuedAt),
    currency,
    lineItems: doc.lineItems.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      unitAmount: item.unitAmount,
      amount: item.amount,
    })),
    subtotal: doc.subtotal,
    tax: doc.tax,
    total: doc.total,
    taxLabel: doc.taxLabel ?? null,
    billingDetails: {
      name: doc.billingDetails.name,
      email: doc.billingDetails.email,
      companyName: doc.billingDetails.companyName ?? null,
      gstin: doc.billingDetails.gstin ?? null,
      address: doc.billingDetails.address ?? null,
    },
    seller: { name: doc.seller.name, address: doc.seller.address ?? null, gstin: doc.seller.gstin ?? null },
    payment: {
      transactionId: toId(doc.transaction),
      kind: tx?.kind ?? "SUBSCRIPTION_PAYMENT",
      status: tx?.status ?? "CAPTURED",
      razorpayPaymentId: tx?.razorpayPaymentId ?? null,
      capturedAt: toIsoOrNull(tx?.capturedAt ?? null),
    },
    userId: toId(doc.user),
    isDemo: Boolean(doc.isDemo),
  };
}

/** Invoice ids and numbers for a set of transactions (history tables). */
export async function invoicesByTransaction(transactionIds: Types.ObjectId[]): Promise<Map<string, { id: string; number: string }>> {
  if (transactionIds.length === 0) return new Map();
  const docs = await InvoiceModel.find({ transaction: { $in: transactionIds } })
    .select({ _id: 1, number: 1, transaction: 1 })
    .lean();
  return new Map(docs.map((doc) => [toId(doc.transaction), { id: toId(doc._id), number: doc.number }]));
}
