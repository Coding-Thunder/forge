import "server-only";
import type { Route } from "next";
import type { Role } from "@/lib/domain/enums";
import type { ConversationContextRefs } from "./types";

/**
 * Links of the messaging domain, per role (§24). Values are §24 routes built
 * from ids; they are cast to `Route` because typed routes cannot check a
 * computed string.
 */

export type MessagesPath = "/dashboard/messages" | "/client/messages";

/** The messages page of a role's area, or null for roles without one (staff, no role yet). */
export function messagesPathFor(role: Role | null): MessagesPath | null {
  if (role === "FREELANCER") return "/dashboard/messages";
  if (role === "CLIENT") return "/client/messages";
  return null;
}

/** `/dashboard/messages?c=<id>` or `/client/messages?c=<id>`; null for roles without a messages page. */
export function conversationHref(role: Role | null, conversationId: string): Route | null {
  const base = messagesPathFor(role);
  return base ? (`${base}?c=${conversationId}` as Route) : null;
}

/** Where the record a conversation is about lives, for the viewer's role. */
export function contextHrefFor(role: Role | null, context: ConversationContextRefs): Route | null {
  const freelancer = role === "FREELANCER";
  const client = role === "CLIENT";
  switch (context.type) {
    case "PROPOSAL":
      if (freelancer && context.proposalId) return `/dashboard/applications/${context.proposalId}` as Route;
      if (client && context.jobId) {
        return (context.proposalId
          ? `/client/jobs/${context.jobId}?proposal=${context.proposalId}`
          : `/client/jobs/${context.jobId}`) as Route;
      }
      return null;
    case "CONTRACT":
      if (!context.contractId) return null;
      if (freelancer) return `/dashboard/projects/${context.contractId}` as Route;
      if (client) return `/client/contracts/${context.contractId}` as Route;
      return null;
    case "INVITATION":
      if (freelancer) return "/dashboard/invitations" as Route;
      if (client && context.jobId) return `/client/jobs/${context.jobId}` as Route;
      return null;
    case "DIRECT":
      return null;
  }
}
