import { describe, expect, it } from "vitest";
import { createMembershipOrderSchema, grantComplimentarySchema, reportCheckoutFailureSchema, verifyPaymentSchema } from "@/lib/validation/billing";
import { processWithdrawalSchema, withdrawalRequestSchema } from "@/lib/validation/payments";

/** Shared billing and payment schemas: the client names a plan, never an amount (§21). */

const USER_ID = "65f0c0ffee0000000000abcd";

describe("membership schemas", () => {
  it("accepts only the two plans and nothing about prices", () => {
    expect(createMembershipOrderSchema.parse({ plan: "MONTHLY" })).toEqual({ plan: "MONTHLY" });
    expect(createMembershipOrderSchema.parse({ plan: "ANNUAL", amount: 1 })).toEqual({ plan: "ANNUAL" });
    expect(createMembershipOrderSchema.safeParse({ plan: "FREE" }).success).toBe(false);
  });

  it("checks the Checkout handler values", () => {
    expect(verifyPaymentSchema.safeParse({ orderId: "order_ABC123", paymentId: "pay_ABC123", signature: "ab".repeat(32) }).success).toBe(true);
    expect(verifyPaymentSchema.safeParse({ orderId: "order_A/../x", paymentId: "pay_ABC123", signature: "x" }).success).toBe(false);
    expect(verifyPaymentSchema.safeParse({ orderId: "order_ABC123", paymentId: "pay_ABC123", signature: "" }).success).toBe(false);
  });

  it("keeps failure reasons short", () => {
    const parsed = reportCheckoutFailureSchema.parse({ orderId: "order_ABC123", reason: "x".repeat(1_000) });
    expect(parsed.reason).toHaveLength(300);
  });

  it("limits complimentary grants to 1-24 whole months with a reason", () => {
    expect(grantComplimentarySchema.parse({ userId: USER_ID, months: "3", reason: "Partner pilot" })).toMatchObject({ months: 3 });
    for (const months of [0, 25, 1.5]) {
      expect(grantComplimentarySchema.safeParse({ userId: USER_ID, months, reason: "Partner pilot" }).success, String(months)).toBe(false);
    }
    expect(grantComplimentarySchema.safeParse({ userId: USER_ID, months: 1, reason: "x" }).success).toBe(false);
  });
});

describe("withdrawal schemas", () => {
  it("takes rupees and outputs paise", () => {
    const parsed = withdrawalRequestSchema.parse({ amount: "1,250.50", method: "UPI", upiId: " Meera@OKAXIS " });
    expect(parsed).toMatchObject({ amount: 125_050, method: "UPI", upiId: "meera@okaxis" });
  });

  it("requires a valid UPI ID for UPI payouts", () => {
    const result = withdrawalRequestSchema.safeParse({ amount: "100", method: "UPI", upiId: "not-a-upi" });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toContain("upiId");
  });

  it("requires a holder name, account number and IFSC for bank transfers", () => {
    const ok = withdrawalRequestSchema.parse({
      amount: 500,
      method: "BANK_TRANSFER",
      accountName: "Meera Iyer",
      accountNumber: "1234 5678 9012",
      ifsc: "hdfc0001234",
    });
    expect(ok).toMatchObject({ accountNumber: "123456789012", ifsc: "HDFC0001234" });
    const bad = withdrawalRequestSchema.safeParse({ amount: 500, method: "BANK_TRANSFER", accountName: "", accountNumber: "12", ifsc: "HDFC1" });
    expect(bad.error?.issues.map((issue) => issue.path.join(".")).sort()).toEqual(["accountName", "accountNumber", "ifsc"]);
  });

  it("refuses amounts under one rupee", () => {
    expect(withdrawalRequestSchema.safeParse({ amount: "0.50", method: "UPI", upiId: "meera@okaxis" }).success).toBe(false);
  });

  it("asks for a reference when marking paid and a reason when rejecting", () => {
    expect(processWithdrawalSchema.safeParse({ withdrawalId: USER_ID, action: "MARK_PAID" }).success).toBe(false);
    expect(processWithdrawalSchema.safeParse({ withdrawalId: USER_ID, action: "MARK_PAID", reference: "UTR123" }).success).toBe(true);
    expect(processWithdrawalSchema.safeParse({ withdrawalId: USER_ID, action: "REJECT", reason: "" }).success).toBe(false);
    expect(processWithdrawalSchema.safeParse({ withdrawalId: USER_ID, action: "APPROVE" }).success).toBe(true);
  });
});
