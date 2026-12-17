import "server-only";
import { createTransport } from "nodemailer";
import { env } from "@/lib/env";
import type { EmailTransport } from "@/lib/domain/enums";

/**
 * Email transports.
 *
 * - `outbox` (development): nothing leaves the machine; the caller stores the
 *   message in `emailOutbox`, where /dev/outbox shows it.
 * - `resend`: Resend's REST API (https://api.resend.com/emails) with fetch.
 * - `smtp`: any SMTP server through nodemailer.
 *
 * A transport throws `EmailDeliveryError` when delivery fails; `sendEmail`
 * catches it, records the failure and returns FAILED.
 */

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
}

export interface DeliveryResult {
  providerMessageId: string | null;
}

export class EmailDeliveryError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "EmailDeliveryError";
  }
}

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const PROVIDER_TIMEOUT_MS = 15_000;

function trimMessage(value: string, max = 300): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

async function deliverWithResend(message: OutgoingEmail): Promise<DeliveryResult> {
  const { RESEND_API_KEY, EMAIL_FROM } = env();
  if (!RESEND_API_KEY) throw new EmailDeliveryError("RESEND_API_KEY is not configured");
  let response: Response;
  try {
    response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch (error) {
    throw new EmailDeliveryError("Could not reach the Resend API", { cause: error });
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      payload && typeof payload === "object" && "message" in payload && typeof payload.message === "string"
        ? payload.message
        : response.statusText;
    throw new EmailDeliveryError(`Resend rejected the email (HTTP ${response.status}): ${trimMessage(detail)}`);
  }
  const id = payload && typeof payload === "object" && "id" in payload && typeof payload.id === "string" ? payload.id : null;
  return { providerMessageId: id };
}

type SmtpTransporter = ReturnType<typeof createTransport>;
let smtpTransporter: SmtpTransporter | null = null;

function getSmtpTransporter(): SmtpTransporter {
  if (smtpTransporter) return smtpTransporter;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_SECURE } = env();
  if (!SMTP_HOST || !SMTP_PORT) throw new EmailDeliveryError("SMTP_HOST and SMTP_PORT are not configured");
  smtpTransporter = createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE ?? SMTP_PORT === 465,
    ...(SMTP_USER && SMTP_PASSWORD ? { auth: { user: SMTP_USER, pass: SMTP_PASSWORD } } : {}),
    connectionTimeout: PROVIDER_TIMEOUT_MS,
    greetingTimeout: PROVIDER_TIMEOUT_MS,
    socketTimeout: PROVIDER_TIMEOUT_MS,
  });
  return smtpTransporter;
}

async function deliverWithSmtp(message: OutgoingEmail): Promise<DeliveryResult> {
  const transporter = getSmtpTransporter();
  try {
    const info: unknown = await transporter.sendMail({
      from: env().EMAIL_FROM,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.replyTo ? { replyTo: message.replyTo } : {}),
    });
    const messageId =
      info && typeof info === "object" && "messageId" in info && typeof info.messageId === "string" ? info.messageId : null;
    return { providerMessageId: messageId };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown error";
    throw new EmailDeliveryError(`SMTP delivery failed: ${trimMessage(detail)}`, { cause: error });
  }
}

/** The configured transport, or null when FORGE sends no email (EMAIL_TRANSPORT=none). */
export function currentTransport(): EmailTransport | null {
  const transport = env().EMAIL_TRANSPORT;
  return transport === "none" ? null : transport;
}

/** Delivers through the configured transport. The outbox transport delivers nothing. */
export async function deliver(transport: EmailTransport, message: OutgoingEmail): Promise<DeliveryResult> {
  switch (transport) {
    case "resend":
      return deliverWithResend(message);
    case "smtp":
      return deliverWithSmtp(message);
    case "outbox":
      return { providerMessageId: null };
  }
}
