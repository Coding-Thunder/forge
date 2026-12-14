import "server-only";
import { CONTACT_TOPIC_LABELS } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { env } from "@/lib/env";
import type { ContactMessageValues } from "@/lib/validation/contact";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toObjectId } from "@/server/db/dto";
import { emailTemplates, sendEmail } from "@/server/email";
import { ReadOnlyError } from "@/server/errors";
import { logger } from "@/server/logger";
import { ContactMessageModel } from "@/server/models/contact-message";
import { getPlatformSettings } from "@/server/services/settings";

/**
 * The public contact form (F1). Every submission is stored in
 * `contactMessages` for the admin team (F8 handles them on /admin/reports).
 * When a support address is configured (`SUPPORT_EMAIL`, else the public
 * support email in the platform settings), a copy goes there with the
 * sender as Reply-To. Nothing is sent to the sender, so the form cannot be
 * used to send email to arbitrary addresses.
 */

export interface ContactSubmissionContext {
  viewer: Viewer | null;
  ip: string | null;
}

export interface ContactSubmissionResult {
  id: string;
}

/** Where copies of contact messages go: `SUPPORT_EMAIL`, else `support.email` from the settings, else nowhere. */
export async function contactRecipient(): Promise<string | null> {
  const fromEnv = env().SUPPORT_EMAIL;
  if (fromEnv) return fromEnv;
  const settings = await getPlatformSettings();
  return settings.support.email ?? null;
}

async function sendCopy(id: string, input: ContactMessageValues): Promise<void> {
  try {
    const to = await contactRecipient();
    if (!to) return;
    const email = emailTemplates.contactCopy({
      name: input.name,
      email: input.email,
      topic: CONTACT_TOPIC_LABELS[input.topic],
      message: input.message,
    });
    const result = await sendEmail({ to, ...email, category: "CONTACT", replyTo: input.email });
    if (result.status !== "SENT") logger.warn("contact.copy_not_sent", { messageId: id, status: result.status });
  } catch (error) {
    // The message is already stored; a missing copy must not fail the form.
    logger.warn("contact.copy_failed", { messageId: id, error });
  }
}

/**
 * Stores a contact form message and copies it to support. Refused during a
 * support view (read-only); signed-in senders are linked to their account.
 */
export async function submitContactMessage(
  input: ContactMessageValues,
  context: ContactSubmissionContext,
): Promise<ContactSubmissionResult> {
  if (context.viewer?.supportView) throw new ReadOnlyError();
  await connectDB();
  const doc = await ContactMessageModel.create({
    name: input.name,
    email: input.email,
    topic: input.topic,
    message: input.message,
    status: "NEW",
    user: context.viewer ? toObjectId(context.viewer.id) : null,
    ip: context.ip ? context.ip.slice(0, LIMITS.contact.ipMax) : null,
  });
  const id = doc._id.toHexString();
  logger.info("contact.message_received", { messageId: id, topic: input.topic, signedIn: context.viewer !== null });
  await sendCopy(id, input);
  return { id };
}
