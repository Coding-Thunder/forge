import { BillingPageSkeleton } from "@/components/billing/billing-skeleton";

export default function ClientPaymentsLoading() {
  return <BillingPageSkeleton label="Loading payments and billing" withStats />;
}
