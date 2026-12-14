import { z } from "zod";
import { CONTACT_TOPIC_LABELS, CONTACT_TOPICS, type ContactTopic } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { emailSchema, trimmedString } from "@/lib/validation/common";

/**
 * The public contact form (F1). Isomorphic: the form validates with this
 * schema and the `contact.send` action checks it again on the server.
 */

export const CONTACT_NAME_MIN = 2;
export const CONTACT_MESSAGE_MIN = 20;

/** Contact form submissions allowed per client IP: 5 an hour (rate-limited, docs/ARCHITECTURE.md §16). */
export const CONTACT_RATE_LIMIT = { limit: 5, windowSec: 60 * 60 } as const;

/** Line breaks and other control characters never belong in a name (it ends up in an email subject). */
function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export const contactMessageSchema = z.object({
  name: trimmedString(CONTACT_NAME_MIN, LIMITS.contact.nameMax).refine(
    (value) => !hasControlCharacter(value),
    "Enter your name on one line.",
  ),
  email: emailSchema,
  topic: z.enum(CONTACT_TOPICS, "Choose a topic."),
  message: trimmedString(CONTACT_MESSAGE_MIN, LIMITS.contact.messageMax),
});

export type ContactMessageInput = z.input<typeof contactMessageSchema>;
export type ContactMessageValues = z.output<typeof contactMessageSchema>;

export const CONTACT_TOPIC_OPTIONS: readonly { value: ContactTopic; label: string }[] = CONTACT_TOPICS.map((value) => ({
  value,
  label: CONTACT_TOPIC_LABELS[value],
}));

/** `?topic=billing` (any case) → the topic, or undefined. */
export function contactTopicFromQuery(value: string | null | undefined): ContactTopic | undefined {
  if (!value) return undefined;
  const upper = value.trim().toUpperCase();
  return CONTACT_TOPICS.find((topic) => topic === upper);
}
