import type { Metadata } from "next";
import { MessagesScreen } from "@/components/messages/messages-screen";
import { requireRole } from "@/server/auth/viewer";

export const metadata: Metadata = { title: "Messages" };

/** Client messages (§24): conversations with freelancers; `?c=<id>` opens one. Membership required (§18). */
export default async function ClientMessagesPage({ searchParams }: PageProps<"/client/messages">) {
  const viewer = await requireRole("CLIENT");
  return <MessagesScreen viewer={viewer} basePath="/client/messages" searchParams={await searchParams} />;
}
