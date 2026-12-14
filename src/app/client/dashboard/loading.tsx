import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";

export default function ClientDashboardLoading() {
  return <DashboardSkeleton label="Loading your dashboard" stats={6} statColumns={3} />;
}
