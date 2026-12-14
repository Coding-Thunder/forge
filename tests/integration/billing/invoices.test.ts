import { describe, expect, it } from "vitest";
import { withTransaction } from "@/server/db/transaction";
import { InvoiceModel } from "@/server/models/invoice";
import { TransactionModel } from "@/server/models/transaction";
import { getInvoice, invoiceYear, issueInvoice, listInvoicesForUser } from "@/server/services/billing/invoices";
import { createActor, createClientProfile, createPlatformSettings, createTransaction } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

/**
 * Invoices (docs/ARCHITECTURE.md §21): one per captured payment, numbered
 * FORGE-YYYY-000001 from a yearly sequence, with a snapshot of the seller
 * details, visible only to the payer and to staff.
 */

setupTestDatabase();

async function issueFor(transactionId: string, issuedAt = new Date()) {
  const transaction = await TransactionModel.findById(transactionId).orFail().lean();
  return withTransaction((session) => issueInvoice({ transaction, description: "FORGE membership, 1 month", issuedAt }, session));
}

describe("issueInvoice", () => {
  it("issues one invoice per payment with the tax breakdown and a snapshot of the seller", async () => {
    await createPlatformSettings({
      billing: { sellerName: "FORGE Technologies", sellerAddress: "Bengaluru, Karnataka", gstin: "29ABCDE1234F1Z5", taxRatePercent: 18 },
    });
    const { user, actor } = await createActor({ role: "CLIENT" });
    await createClientProfile({ user: user._id, companyName: "Kite Logistics" });
    const tx = await createTransaction({ user: user._id, amount: 9_900, breakdown: { subtotal: 8_390, tax: 1_510, taxLabel: "GST 18%" } });

    const first = await issueFor(tx._id.toHexString());
    const second = await issueFor(tx._id.toHexString());
    expect(second).toEqual(first);
    expect(first.number).toBe(`FORGE-${invoiceYear(new Date())}-000001`);
    expect(await InvoiceModel.countDocuments({ transaction: tx._id })).toBe(1);

    await createPlatformSettings({ billing: { sellerName: "FORGE Renamed", gstin: null } });
    const invoice = await getInvoice(actor, first.id.toHexString());
    expect(invoice).toMatchObject({
      number: first.number,
      status: "PAID",
      environment: "TEST",
      subtotal: 8_390,
      tax: 1_510,
      total: 9_900,
      taxLabel: "GST 18%",
      seller: { name: "FORGE Technologies", address: "Bengaluru, Karnataka", gstin: "29ABCDE1234F1Z5" },
      billingDetails: { name: user.fullName, email: user.email, companyName: "Kite Logistics" },
      payment: { transactionId: tx._id.toHexString(), kind: "SUBSCRIPTION_PAYMENT", status: "CAPTURED" },
    });
    expect(invoice.lineItems).toEqual([{ description: "FORGE membership, 1 month", quantity: 1, unitAmount: 8_390, amount: 8_390 }]);
  });

  it("numbers invoices issued at the same time uniquely and in sequence", async () => {
    const transactions = await Promise.all(Array.from({ length: 5 }, () => createTransaction()));
    const issued = await Promise.all(transactions.map((tx) => issueFor(tx._id.toHexString())));
    const year = invoiceYear(new Date());
    expect(issued.map((invoice) => invoice.number).sort()).toEqual(
      [1, 2, 3, 4, 5].map((n) => `FORGE-${year}-${String(n).padStart(6, "0")}`),
    );
  });

  it("uses the Asia/Kolkata year of the payment and starts each year at 000001", async () => {
    const newYearInIndia = new Date("2026-12-31T19:00:00.000Z");
    expect(invoiceYear(newYearInIndia)).toBe(2027);
    const late = await issueFor((await createTransaction())._id.toHexString(), new Date("2026-12-31T18:00:00.000Z"));
    const early = await issueFor((await createTransaction())._id.toHexString(), newYearInIndia);
    expect(late.number).toBe("FORGE-2026-000001");
    expect(early.number).toBe("FORGE-2027-000001");
  });

  it("never invoices a record that was not a Razorpay payment", async () => {
    const payout = await createTransaction({
      kind: "WITHDRAWAL_PAYOUT",
      provider: "MANUAL",
      environment: "NONE",
      status: "RECORDED",
      razorpayOrderId: null,
      razorpayPaymentId: null,
    });
    await expect(issueFor(payout._id.toHexString())).rejects.toThrow(/only for Razorpay payments/);
    expect(await InvoiceModel.countDocuments({})).toBe(0);
  });
});

describe("getInvoice and listInvoicesForUser", () => {
  it("shows an invoice to its owner and to staff, and to nobody else", async () => {
    const { user, actor: owner } = await createActor({ role: "FREELANCER" });
    const { actor: other } = await createActor({ role: "CLIENT" });
    const { actor: admin } = await createActor({ role: "ADMIN", username: null });
    const tx = await createTransaction({ user: user._id });
    const { id } = await issueFor(tx._id.toHexString());
    const invoiceId = id.toHexString();

    await expect(getInvoice(owner, invoiceId)).resolves.toMatchObject({ id: invoiceId, userId: owner.id });
    await expect(getInvoice(admin, invoiceId)).resolves.toMatchObject({ id: invoiceId });
    expect(await catchError(getInvoice(other, invoiceId))).toMatchObject({ code: "NOT_FOUND" });
    expect(await catchError(getInvoice(owner, "not-an-invoice"))).toMatchObject({ code: "NOT_FOUND" });
    expect(await catchError(getInvoice(owner, "0123456789abcdef01234567"))).toMatchObject({ code: "NOT_FOUND" });
  });

  it("lists only the user's own invoices, newest first", async () => {
    const { user } = await createActor({ role: "FREELANCER" });
    const older = await issueFor((await createTransaction({ user: user._id }))._id.toHexString(), new Date(Date.now() - 86_400_000));
    const newer = await issueFor((await createTransaction({ user: user._id }))._id.toHexString());
    await issueFor((await createTransaction())._id.toHexString());

    const listed = await listInvoicesForUser(user._id.toHexString());
    expect(listed.map((invoice) => invoice.number)).toEqual([newer.number, older.number]);
    expect(await listInvoicesForUser("not-an-id")).toEqual([]);
  });
});
