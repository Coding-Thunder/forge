import type { Metadata } from "next";
import { MembershipBilling } from "@/components/billing/membership-billing";
import { PATHS, toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { requireRole } from "@/server/auth/viewer";
import { firstParam, planFromQuery } from "@/server/services/billing/navigation";

export const metadata: Metadata = { title: "Membership and billing" };

/** Freelancer membership: status, cancel or resume, renewal, payment history and invoices (§24, membership not required). */
export default async function FreelancerSubscriptionPage({ searchParams }: PageProps<"/dashboard/subscription">) {
  const viewer = await requireRole("FREELANCER", { membership: "exempt" });
  const query = await searchParams;
  return (
    <>
      <PageHeader
        title="Membership and billing"
        description="Your FORGE membership, renewals, payments and invoices. Memberships are prepaid and never renew automatically."
      />
      <MembershipBilling viewer={viewer} billingPath={toRoute(PATHS.freelancer.subscription)} plan={planFromQuery(firstParam(query.plan))} />
    </>
  );
}
