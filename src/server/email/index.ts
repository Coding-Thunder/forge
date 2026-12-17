import "server-only";
import type { ClientSession, Types } from "mongoose";
import { env, isProduction } from "@/lib/env";
import type { EmailCategory, EmailTransport } from "@/lib/domain/enums";
import { connectDB } from "@/server/db/connect";
import { logger } from "@/server/logger";
import { EmailOutboxModel } from "@/server/models/email-outbox";
import { UserModel } from "@/server/models/user";
import { currentTransport, deliver } from "./transports";

export { emailTemplates, escapeHtml, type RenderedEmail } from "./templates";

/**
 * Sending email (docs/ARCHITECTURE.md §19).
 *
 * `sendEmail` never throws into business logic: it returns SENT, SKIPPED or
 * FAILED, and every attempt is recorded in `emailOutbox`.
 *
 * - SKIPPED: addresses on the reserved `.invalid` domain (all demo accounts)
 *   and any address that belongs to a demo user.
 * - EMAIL_TRANSPORT=none (the production default): nothing is sent and
 *   nothing is recorded; every call returns SKIPPED with no outbox record.
 *   Callers never report an email as delivered unless the status is SENT.
 * - Bodies are kept for the development `outbox` transport. For `resend` and
 *   `smtp` in production the body is removed once the attempt finishes.
 *
 * Inside a MongoDB transaction use `queueEmail(input, session)`: it writes a
 * QUEUED row in the transaction and delivers it only after the session ends
 * with that row committed (a rolled-back transaction leaves no row, so
 * nothing is sent).
 */

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  category: EmailCategory;
  replyTo?: string | null;
}

export type SendEmailStatus = "SENT" | "SKIPPED" | "FAILED";

export interface SendEmailResult {
  status: SendEmailStatus;
  /** The emailOutbox record, or null when it could not be written. */
  outboxId: string | null;
}

type SkipReason = "INVALID_DOMAIN" | "DEMO_USER" | "INVALID_ADDRESS";

const ERROR_MAX = 1000;

function normaliseAddress(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Whether /dev/outbox may be shown: always in development and test; in a
 * production build only on a developer machine (FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION
 * with the outbox transport, e.g. end-to-end runs against the local production build).
 */
export function isDevOutboxEnabled(): boolean {
  const settings = env();
  if (settings.NODE_ENV !== "production") return true;
  return settings.FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION && settings.EMAIL_TRANSPORT === "outbox";
}

/** True for addresses on the reserved `.invalid` top-level domain (RFC 2606). */
export function isUndeliverableAddress(address: string): boolean {
  const domain = normaliseAddress(address).split("@")[1] ?? "";
  return domain === "invalid" || domain.endsWith(".invalid");
}

async function skipReasonFor(to: string): Promise<SkipReason | null> {
  if (!to.includes("@") || to.length > 254) return "INVALID_ADDRESS";
  if (isUndeliverableAddress(to)) return "INVALID_DOMAIN";
  const user = await UserModel.findOne({ email: to }).select({ isDemo: 1 }).lean();
  return user?.isDemo ? "DEMO_USER" : null;
}

function keepsBody(transport: EmailTransport): boolean {
  return transport === "outbox" || !isProduction();
}

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : "Unknown error").slice(0, ERROR_MAX);
}

/** Replies reach support: an explicit Reply-To wins (the contact-form copy), else SUPPORT_EMAIL when set. */
function replyToFor(input: { replyTo?: string | null }): string | null {
  return input.replyTo ?? env().SUPPORT_EMAIL ?? null;
}

function logNotSent(category: EmailCategory): void {
  logger.info("email.not_sent", { category, reason: "EMAIL_TRANSPORT=none" });
}

/** Send now and record the attempt. Never throws. */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const to = normaliseAddress(input.to);
  const transport = currentTransport();
  if (!transport) {
    logNotSent(input.category);
    return { status: "SKIPPED", outboxId: null };
  }
  try {
    await connectDB();
    const skipReason = await skipReasonFor(to);
    if (skipReason) {
      const skipped = await EmailOutboxModel.create({
        to: to.slice(0, 254),
        subject: input.subject.slice(0, 300),
        html: "",
        text: "",
        category: input.category,
        transport,
        status: "SKIPPED",
        replyTo: replyToFor(input),
        skipReason,
        attempts: 0,
      });
      logger.info("email.skipped", { category: input.category, reason: skipReason });
      return { status: "SKIPPED", outboxId: skipped._id.toHexString() };
    }

    const record = await EmailOutboxModel.create({
      to,
      subject: input.subject.slice(0, 300),
      html: input.html,
      text: input.text,
      category: input.category,
      transport,
      status: "QUEUED",
      replyTo: replyToFor(input),
      attempts: 0,
    });
    const status = await attemptDelivery(record._id, transport, { ...input, to });
    return { status: status ?? "FAILED", outboxId: record._id.toHexString() };
  } catch (error) {
    logger.error("email.send_failed", { category: input.category, transport, error });
    return { status: "FAILED", outboxId: null };
  }
}

/**
 * Claims a QUEUED record that has not been attempted yet, delivers it and
 * stores the outcome. Returns null when the record was not claimable (already
 * attempted by another caller, or no longer QUEUED), so an email is never
 * delivered twice.
 */
async function attemptDelivery(
  id: Types.ObjectId,
  transport: EmailTransport,
  message: SendEmailInput,
): Promise<SendEmailStatus | null> {
  const claimed = await EmailOutboxModel.findOneAndUpdate(
    { _id: id, status: "QUEUED", attempts: 0 },
    { $inc: { attempts: 1 } },
    { returnDocument: "after" },
  ).lean();
  if (!claimed) return null;
  const bodyUpdate = keepsBody(transport) ? {} : { html: "", text: "" };
  try {
    const result = await deliver(transport, {
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      replyTo: replyToFor(message),
    });
    await EmailOutboxModel.updateOne(
      { _id: id },
      { $set: { status: "SENT", sentAt: new Date(), providerMessageId: result.providerMessageId, error: null, ...bodyUpdate } },
    );
    logger.info("email.sent", { category: message.category, transport });
    return "SENT";
  } catch (error) {
    await EmailOutboxModel.updateOne({ _id: id }, { $set: { status: "FAILED", error: errorText(error), ...bodyUpdate } });
    logger.warn("email.delivery_failed", { category: message.category, transport, error });
    return "FAILED";
  }
}

// Deliveries that wait for a transaction ------------------------------------------

const pendingDeliveries = new Set<Promise<unknown>>();

function track(promise: Promise<unknown>): void {
  pendingDeliveries.add(promise);
  void promise.finally(() => pendingDeliveries.delete(promise));
}

/** Delivers a QUEUED outbox record (written by `queueEmail`) once. Never throws. */
export async function deliverQueuedEmail(outboxId: string): Promise<SendEmailStatus | null> {
  try {
    await connectDB();
    const record = await EmailOutboxModel.findOne({ _id: outboxId, status: "QUEUED" }).lean();
    if (!record) return null;
    return await attemptDelivery(record._id, record.transport, {
      to: record.to,
      subject: record.subject,
      html: record.html,
      text: record.text,
      category: record.category,
      replyTo: record.replyTo ?? null,
    });
  } catch (error) {
    logger.error("email.queued_delivery_failed", { outboxId, error });
    return "FAILED";
  }
}

export type QueueEmailStatus = "QUEUED" | SendEmailStatus;

/**
 * For code running inside a MongoDB transaction: records the email with
 * `session` (QUEUED, or SKIPPED for undeliverable addresses) and delivers it
 * after the session ends, only if the transaction committed. Without an
 * active transaction it sends right away (same as `sendEmail`).
 *
 * Errors writing the record propagate, so the transaction aborts or retries
 * as a whole.
 */
export async function queueEmail(input: SendEmailInput, session: ClientSession | null | undefined): Promise<QueueEmailStatus> {
  if (!session || !session.inTransaction()) return (await sendEmail(input)).status;
  const to = normaliseAddress(input.to);
  const transport = currentTransport();
  if (!transport) {
    logNotSent(input.category);
    return "SKIPPED";
  }
  await connectDB();
  const skipReason = await skipReasonFor(to);
  const [record] = await EmailOutboxModel.create(
    [
      skipReason
        ? {
            to: to.slice(0, 254),
            subject: input.subject.slice(0, 300),
            category: input.category,
            transport,
            status: "SKIPPED",
            replyTo: replyToFor(input),
            skipReason,
            attempts: 0,
          }
        : {
            to,
            subject: input.subject.slice(0, 300),
            html: input.html,
            text: input.text,
            category: input.category,
            transport,
            status: "QUEUED",
            replyTo: replyToFor(input),
            attempts: 0,
          },
    ],
    { session },
  );
  if (!record) throw new Error("email.queue: the outbox record was not created");
  if (skipReason) return "SKIPPED";
  const outboxId = record._id.toHexString();
  session.once("ended", () => {
    track(deliverQueuedEmail(outboxId));
  });
  return "QUEUED";
}

/** Waits for deliveries started after transactions ended (tests and scripts). */
export async function waitForPendingEmails(): Promise<void> {
  while (pendingDeliveries.size > 0) {
    await Promise.allSettled([...pendingDeliveries]);
  }
}

/**
 * Maintenance: delivers QUEUED records older than `olderThanMs` that were
 * never picked up (for example when the process stopped right after a
 * commit). Returns how many were attempted.
 */
export async function deliverStaleQueuedEmails(olderThanMs = 5 * 60_000, limit = 50): Promise<number> {
  await connectDB();
  const stale = await EmailOutboxModel.find({
    status: "QUEUED",
    attempts: 0,
    createdAt: { $lt: new Date(Date.now() - olderThanMs) },
  })
    .sort({ createdAt: 1 })
    .limit(limit)
    .select({ _id: 1 })
    .lean();
  for (const record of stale) {
    await deliverQueuedEmail(record._id.toHexString());
  }
  return stale.length;
}
