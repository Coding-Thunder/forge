import { PageSkeleton, StatsSkeleton } from "@/components/shared/loading-skeleton";

export default function AdminAnalyticsLoading() {
  return (
    <PageSkeleton>
      <div className="space-y-6">
        <StatsSkeleton count={4} className="xl:grid-cols-2" />
        <StatsSkeleton count={4} className="xl:grid-cols-2" />
      </div>
    </PageSkeleton>
  );
}
