import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import ClientPaymentsPage from "@/app/client/payments/page";
import FreelancerEarningsPage from "@/app/dashboard/earnings/page";
import FreelancerSubscriptionPage from "@/app/dashboard/subscription/page";
import InvoicePage from "@/app/invoices/[id]/page";
import MembershipLayout from "@/app/membership/layout";
import MembershipPage from "@/app/membership/page";
import MembershipStatusPage from "@/app/membership/status/page";
import { MembershipBilling } from "@/components/billing/membership-billing";
import { MembershipCheckout } from "@/components/billing/membership-checkout";
import {
  cancelMembershipAction,
  createMembershipOrderAction,
  inspectMembershipCheckoutAction,
  reportCheckoutFailureAction,
} from "@/server/actions/billing";
import { createMilestonePaymentOrderAction } from "@/server/actions/payments";
import { cancelWithdrawalAction, requestWithdrawalAction } from "@/server/actions/withdrawals";
import { requireViewer } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { TransactionModel } from "@/server/models/transaction";
import { WithdrawalModel } from "@/server/models/withdrawal";
import { createInvoice, createPlatformSettings, createTransaction, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { expectNotFound, expectRedirect, setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";
import { startBillingSimulator, type BillingSimulator } from "./razorpay-harness";

/**
 * The Payment Shield (docs/ARCHITECTURE.md §18, §24) on F7's actions and
 * pages: milestone payments, withdrawals and earnings are for members only;
 * the membership checkout, the billing pages and invoices stay open to
 * accounts without a membership, so they can pay and see their records.
 */

setupTestDatabase();

const WITHOUT_ACCESS = ["none", "pending", "failed", "expired", "refunded", "revoked"] as const satisfies readonly MembershipFixture[];
const SAMPLE_ID = "65f0c0ffee0000000000abcd";
const MEMBERSHIP_REQUIRED = { ok: false, error: { code: "MEMBERSHIP_REQUIRED" } };

let simulator: BillingSimulator;

beforeAll(async () => {
  simulator = await startBillingSimulator();
});

afterAll(async () => {
  await simulator.close();
});

beforeEach(() => {
  simulator.useTestKeys();
});

async function signedIn(options: Parameters<typeof createPasswordUser>[0]) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

function onPage(pathname: string, search = ""): void {
  setRequestHeaders({ "x-forge-pathname": pathname, "x-forge-search": search, "x-forwarded-for": "198.51.100.41" });
}

const noParams = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };

/** Titles, descriptions and literal text of an element tree (components are not run). */
function textOf(node: unknown): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (typeof node === "object" && "props" in node) {
    const props = (node as { props: Record<string, unknown> }).props;
    const own = ["title", "description"].map((key) => (typeof props[key] === "string" ? props[key] : "")).join(" ");
    return `${own} ${textOf(props.children)}`;
  }
  return "";
}

describe("member-only payment actions", () => {
  it.each(WITHOUT_ACCESS)("%s: milestone payments and withdrawals answer MEMBERSHIP_REQUIRED", async (fixture) => {
    await createPlatformSettings({ features: { withdrawalsEnabled: true } });
    await signedIn({ role: "CLIENT", membership: fixture });
    onPage("/client/payments");
    expect(await createMilestonePaymentOrderAction({ milestoneId: SAMPLE_ID })).toMatchObject(MEMBERSHIP_REQUIRED);

    await signedIn({ role: "FREELANCER", membership: fixture });
    onPage("/dashboard/earnings");
    expect(await requestWithdrawalAction({ amount: "100", method: "UPI", upiId: "ravi@okaxis" })).toMatchObject(MEMBERSHIP_REQUIRED);
    expect(await cancelWithdrawalAction({ withdrawalId: SAMPLE_ID })).toMatchObject(MEMBERSHIP_REQUIRED);
    expect(await WithdrawalModel.countDocuments({})).toBe(0);
    expect(await TransactionModel.countDocuments({ kind: "MILESTONE_PAYMENT" })).toBe(0);
  });

  it("let members through to the service rules", async () => {
    await signedIn({ role: "FREELANCER", membership: "active" });
    onPage("/dashboard/earnings");
    expect(await requestWithdrawalAction({ amount: "100", method: "UPI", upiId: "ravi@okaxis" })).toMatchObject({
      ok: false,
      error: { code: "CONFLICT", message: "Withdrawals are not available on FORGE right now." },
    });
  });
});

describe("membership actions", () => {
  it.each(WITHOUT_ACCESS)("%s: checkout, status and failure reporting stay open", async (fixture) => {
    await signedIn({ role: "FREELANCER", membership: fixture });
    onPage("/membership");
    const order = await createMembershipOrderAction({ plan: "MONTHLY" });
    if (!order.ok) throw new Error(`checkout refused: ${order.error.code}`);
    expect(order.data).toMatchObject({ amount: expect.any(Number), testMode: true });

    expect(await inspectMembershipCheckoutAction({ orderId: order.data.orderId })).toMatchObject({ ok: true, data: { outcome: "NOT_PAID" } });
    expect(await reportCheckoutFailureAction({ orderId: order.data.orderId, reason: "Checkout was closed." })).toMatchObject({ ok: true });
    expect(await cancelMembershipAction({})).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
  });
});

describe("F7 pages", () => {
  it.each(WITHOUT_ACCESS)("%s: membership, billing and invoice pages render; earnings sends the account to /membership", async (fixture) => {
    const freelancer = await signedIn({ role: "FREELANCER", membership: fixture });
    onPage("/membership");
    await expect(MembershipLayout({ children: null, params: Promise.resolve({}) })).resolves.toBeTruthy();
    expect(textOf(await MembershipPage(noParams))).not.toContain("Your membership is active");
    await expect(MembershipCheckout({ next: "/dashboard", context: "membership" })).resolves.toBeTruthy();
    onPage("/membership/status", "?tx=not-a-checkout");
    expect(textOf(await MembershipStatusPage({ ...noParams, searchParams: Promise.resolve({ tx: "not-a-checkout" }) }))).toContain(
      "We could not find this checkout",
    );

    onPage("/dashboard/subscription");
    expect(textOf(await FreelancerSubscriptionPage(noParams))).toContain("Membership and billing");
    const viewer = await requireViewer({ membership: "exempt" });
    await expect(MembershipBilling({ viewer, billingPath: "/dashboard/subscription" })).resolves.toBeTruthy();

    const payment = await createTransaction({ user: toObjectId(freelancer.userId) });
    const invoice = await createInvoice({ transaction: payment._id });
    onPage(`/invoices/${invoice._id.toHexString()}`);
    await expect(InvoicePage({ ...noParams, params: Promise.resolve({ id: invoice._id.toHexString() }) })).resolves.toBeTruthy();

    onPage("/dashboard/earnings");
    expect(await expectRedirect(FreelancerEarningsPage(), "/membership")).toBe(`/membership?next=${encodeURIComponent("/dashboard/earnings")}`);

    await signedIn({ role: "CLIENT", membership: fixture });
    onPage("/client/payments");
    const clientPage = textOf(await ClientPaymentsPage(noParams));
    expect(clientPage).toContain("Payments and billing");
    expect(clientPage).toContain("Milestone payments are for members");
    onPage(`/invoices/${invoice._id.toHexString()}`);
    await expectNotFound(InvoicePage({ ...noParams, params: Promise.resolve({ id: invoice._id.toHexString() }) }));
  });

  it("offer staff and demo accounts, which need no membership, a way on from /membership", async () => {
    await createPlatformSettings({ features: { showcaseLogins: true } });
    await signedIn({ role: "ADMIN" });
    onPage("/membership");
    expect(textOf(await MembershipPage(noParams))).toContain("Continue");

    await signedIn({ role: "CLIENT", isDemo: true, isShowcase: true });
    onPage("/membership");
    expect(textOf(await MembershipPage(noParams))).toContain("Continue");

    await signedIn({ role: "FREELANCER", membership: "none" });
    onPage("/membership");
    expect(textOf(await MembershipPage(noParams))).not.toContain("Continue");
  });

  it("show members their earnings and milestone payments", async () => {
    await signedIn({ role: "FREELANCER", membership: "active" });
    onPage("/dashboard/earnings");
    const earnings = textOf(await FreelancerEarningsPage());
    expect(earnings).toContain("Earnings");
    expect(earnings).toContain("Withdrawals are switched off");

    await signedIn({ role: "CLIENT", membership: "complimentary" });
    onPage("/client/payments");
    expect(textOf(await ClientPaymentsPage(noParams))).not.toContain("Milestone payments are for members");
  });
});
