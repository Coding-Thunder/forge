import type { Metadata } from "next";
import { NotificationsScreen } from "@/components/notifications/notifications-screen";
import { requireRole } from "@/server/auth/viewer";

export const metadata: Metadata = { title: "Notifications" };

/** Freelancer notifications (§19, §24). Membership exempt (§18): account updates must reach members without a plan. */
export default async function FreelancerNotificationsPage({ searchParams }: PageProps<"/dashboard/notifications">) {
  const viewer = await requireRole("FREELANCER", { membership: "exempt" });
  return <NotificationsScreen viewer={viewer} basePath="/dashboard/notifications" searchParams={await searchParams} />;
}
