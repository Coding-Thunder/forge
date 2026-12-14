import type { Metadata } from "next";
import { NotificationsScreen } from "@/components/notifications/notifications-screen";
import { requireRole } from "@/server/auth/viewer";

export const metadata: Metadata = { title: "Notifications" };

/** Client notifications (§19, §24). Membership exempt (§18): account updates must reach members without a plan. */
export default async function ClientNotificationsPage({ searchParams }: PageProps<"/client/notifications">) {
  const viewer = await requireRole("CLIENT", { membership: "exempt" });
  return <NotificationsScreen viewer={viewer} basePath="/client/notifications" searchParams={await searchParams} />;
}
