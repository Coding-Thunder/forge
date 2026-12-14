import type { Metadata } from "next";
import { MessagesScreen } from "@/components/messages/messages-screen";
import { requireRole } from "@/server/auth/viewer";

export const metadata: Metadata = { title: "Messages" };

/** Freelancer messages (§24): conversations with clients; `?c=<id>` opens one. Membership required (§18). */
export default async function FreelancerMessagesPage({ searchParams }: PageProps<"/dashboard/messages">) {
  const viewer = await requireRole("FREELANCER");
  return <MessagesScreen viewer={viewer} basePath="/dashboard/messages" searchParams={await searchParams} />;
}
