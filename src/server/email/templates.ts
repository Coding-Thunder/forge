import "server-only";
import { absoluteUrl, env } from "@/lib/env";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";

/**
 * Branded transactional email templates. Every template returns a subject,
 * an HTML body (table layout with inline styles, which email clients render
 * consistently) and a plain-text body with the same content.
 *
 * All interpolated values are HTML-escaped; links must be absolute http(s)
 * URLs (anything else is dropped).
 */

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const COLORS = {
  page: "#f4f4f3",
  card: "#ffffff",
  border: "#e4e4e1",
  ink: "#1b1b1a",
  muted: "#5f5f5b",
  ember: "#d4471d",
  emberText: "#ffffff",
  note: "#f7f7f5",
} as const;

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Returns the URL when it is an absolute http(s) URL, otherwise null. */
function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Plain text to HTML paragraphs (blank lines separate paragraphs, single newlines become <br>). */
function paragraphs(text: string): string {
  return text
    .trim()
    .split(/\n{2,}/)
    .map(
      (block) =>
        `<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:1.6;color:${COLORS.ink};">${escapeHtml(block).replace(/\n/g, "<br>")}</p>`,
    )
    .join("");
}

function button(label: string, href: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td bgcolor="${COLORS.ember}" style="border-radius:6px;"><a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 20px;font-family:${FONT};font-size:15px;font-weight:600;color:${COLORS.emberText};text-decoration:none;border-radius:6px;">${escapeHtml(label)}</a></td></tr></table>`;
}

function keyValueTable(rows: Array<[string, string]>): string {
  const cells = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px 12px;font-family:${FONT};font-size:13px;color:${COLORS.muted};border-bottom:1px solid ${COLORS.border};white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:8px 12px;font-family:${FONT};font-size:14px;color:${COLORS.ink};border-bottom:1px solid ${COLORS.border};">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px;border:1px solid ${COLORS.border};border-radius:6px;border-collapse:separate;">${cells}</table>`;
}

function note(text: string): string {
  return `<p style="margin:0 0 16px;padding:12px 14px;background:${COLORS.note};border-radius:6px;font-family:${FONT};font-size:13px;line-height:1.5;color:${COLORS.muted};">${escapeHtml(text)}</p>`;
}

interface LayoutInput {
  preheader: string;
  heading: string;
  bodyHtml: string;
  footerNote: string;
}

function layout({ preheader, heading, bodyHtml, footerNote }: LayoutInput): string {
  const appUrl = absoluteUrl("/");
  const host = new URL(appUrl).host;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:${COLORS.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${COLORS.page};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;">
<tr><td style="padding:0 4px 16px;font-family:${FONT};font-size:18px;font-weight:700;letter-spacing:0.08em;color:${COLORS.ink};">FORGE<span style="color:${COLORS.ember};">.</span></td></tr>
<tr><td style="background:${COLORS.card};border:1px solid ${COLORS.border};border-radius:8px;padding:32px 28px;">
<h1 style="margin:0 0 20px;font-family:${FONT};font-size:20px;line-height:1.3;font-weight:650;color:${COLORS.ink};">${escapeHtml(heading)}</h1>
${bodyHtml}
</td></tr>
<tr><td style="padding:16px 4px 0;font-family:${FONT};font-size:12px;line-height:1.5;color:${COLORS.muted};">${escapeHtml(footerNote)}<br><a href="${escapeHtml(appUrl)}" style="color:${COLORS.muted};">${escapeHtml(host)}</a></td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function textFooter(footerNote: string): string {
  return `\n\n--\nFORGE\n${footerNote}\n${absoluteUrl("/")}`;
}

function greeting(name: string | null | undefined): string {
  const first = name?.trim().split(/\s+/)[0];
  return first ? `Hi ${first},` : "Hi,";
}

const ACCOUNT_FOOTER = "You are receiving this email because of activity on your FORGE account.";

/** What happens when a membership period ends (§18): stated as it is, for both roles. */
export const AFTER_PERIOD_ENDS =
  "When the period ends you can no longer post or apply to jobs, review proposals, hire, message or work on contracts until you renew. Open jobs stay listed and can still receive proposals, so pause or close any you no longer need. Your profile and your history stay in your account.";

/** Replies go to SUPPORT_EMAIL (sendEmail sets Reply-To to it), so "reply" is offered only when it is set. */
function supportLine(): string {
  const support = env().SUPPORT_EMAIL;
  return support
    ? `Questions? Reply to this email or write to ${support}.`
    : `Questions? Write to us through the contact page: ${absoluteUrl("/contact")}`;
}

// Templates -----------------------------------------------------------------

function verifyEmail(input: { name: string; url: string }): RenderedEmail {
  const url = safeUrl(input.url) ?? absoluteUrl("/verify-email");
  const subject = "Verify your email address";
  const intro = `${greeting(input.name)}\n\nConfirm that this is your email address to finish setting up your FORGE account. Verified accounts can post jobs, send proposals and message other members.`;
  const html = layout({
    preheader: "Confirm your email address to finish setting up FORGE.",
    heading: subject,
    bodyHtml: `${paragraphs(intro)}${button("Verify email address", url)}${paragraphs(`This link expires in 24 hours. If the button does not work, copy this link into your browser:\n${url}`)}${note("If you did not create a FORGE account, you can ignore this email.")}`,
    footerNote: ACCOUNT_FOOTER,
  });
  const text = `${intro}\n\nVerify your email address:\n${url}\n\nThis link expires in 24 hours. If you did not create a FORGE account, you can ignore this email.${textFooter(ACCOUNT_FOOTER)}`;
  return { subject, html, text };
}

function resetPassword(input: { name: string; url: string }): RenderedEmail {
  const url = safeUrl(input.url) ?? absoluteUrl("/forgot-password");
  const subject = "Reset your FORGE password";
  const intro = `${greeting(input.name)}\n\nWe received a request to reset the password for your FORGE account. Choose a new password with the link below.`;
  const html = layout({
    preheader: "Use this link to choose a new password.",
    heading: "Reset your password",
    bodyHtml: `${paragraphs(intro)}${button("Choose a new password", url)}${paragraphs(`This link expires in 1 hour and can be used once. If the button does not work, copy this link into your browser:\n${url}`)}${note("If you did not ask to reset your password, ignore this email: your password stays the same. Resetting it signs you out on every device.")}`,
    footerNote: ACCOUNT_FOOTER,
  });
  const text = `${intro}\n\nChoose a new password:\n${url}\n\nThis link expires in 1 hour and can be used once. If you did not ask to reset your password, ignore this email: your password stays the same.${textFooter(ACCOUNT_FOOTER)}`;
  return { subject, html, text };
}

function welcome(input: { name: string; url?: string }): RenderedEmail {
  const url = safeUrl(input.url) ?? absoluteUrl("/onboarding");
  const subject = "Welcome to FORGE";
  const intro = `${greeting(input.name)}\n\nYour email address is verified. Finish your profile so clients and freelancers know who they are working with: it takes a few minutes and you can come back to it at any time.`;
  const html = layout({
    preheader: "Your email is verified. Finish setting up your profile.",
    heading: "Welcome to FORGE",
    bodyHtml: `${paragraphs(intro)}${button("Continue setting up", url)}${paragraphs(supportLine())}`,
    footerNote: ACCOUNT_FOOTER,
  });
  const text = `${intro}\n\nContinue setting up:\n${url}\n\n${supportLine()}${textFooter(ACCOUNT_FOOTER)}`;
  return { subject, html, text };
}

/** Sent when the setup wizard finishes (step 10): the account is set up and the membership is active. */
function accountReady(input: { name: string; url?: string }): RenderedEmail {
  const url = safeUrl(input.url) ?? absoluteUrl("/");
  const subject = "Your FORGE account is ready";
  const intro = `${greeting(input.name)}\n\nYour account is set up and your membership is active, so you can use the marketplace now. Your profile is how clients and freelancers get to know you: keep it current as your work grows.`;
  const html = layout({
    preheader: "Your account is set up and your membership is active.",
    heading: "Your FORGE account is ready",
    bodyHtml: `${paragraphs(intro)}${button("Open your profile", url)}${paragraphs(supportLine())}`,
    footerNote: ACCOUNT_FOOTER,
  });
  const text = `${intro}\n\nOpen your profile:\n${url}\n\n${supportLine()}${textFooter(ACCOUNT_FOOTER)}`;
  return { subject, html, text };
}

function notification(input: { name: string; title: string; body: string; url?: string | null; subject?: string }): RenderedEmail {
  const url = safeUrl(input.url ?? null);
  const subject = input.subject?.trim() || input.title;
  const footer = "You can choose which emails you receive in your account settings.";
  const html = layout({
    preheader: input.body.slice(0, 140),
    heading: input.title,
    bodyHtml: `${paragraphs(`${greeting(input.name)}\n\n${input.body}`)}${url ? button("Open in FORGE", url) : ""}`,
    footerNote: footer,
  });
  const text = `${greeting(input.name)}\n\n${input.title}\n\n${input.body}${url ? `\n\nOpen in FORGE:\n${url}` : ""}${textFooter(footer)}`;
  return { subject, html, text };
}

function receipt(input: {
  name: string;
  invoiceNumber: string;
  description: string;
  amountMinor: number;
  paidAt: Date | string;
  invoiceUrl: string;
  /** Razorpay's payment id, which the refund policy asks for. */
  paymentReference?: string | null;
}): RenderedEmail {
  const url = safeUrl(input.invoiceUrl) ?? absoluteUrl("/");
  const amount = formatMoney(input.amountMinor);
  // No test-mode wording for members (§21): the payment environment is an admin-only label.
  const subject = `Receipt ${input.invoiceNumber}`;
  const intro = `${greeting(input.name)}\n\nThank you for your payment. Your invoice is available in your account.`;
  const rows: Array<[string, string]> = [
    ["Invoice", input.invoiceNumber],
    ["Description", input.description],
    ["Amount paid", amount],
    ["Date", formatDate(input.paidAt)],
  ];
  if (input.paymentReference) rows.push(["Razorpay payment", input.paymentReference]);
  const html = layout({
    preheader: `Receipt ${input.invoiceNumber} for ${amount}.`,
    heading: "Payment receipt",
    bodyHtml: `${paragraphs(intro)}${keyValueTable(rows)}${button("View invoice", url)}${paragraphs(supportLine())}`,
    footerNote: ACCOUNT_FOOTER,
  });
  const text = `${intro}\n\n${rows
    .map(([label, value]) => `${label}: ${value}`)
    .join("\n")}\n\nView invoice:\n${url}\n\n${supportLine()}${textFooter(ACCOUNT_FOOTER)}`;
  return { subject, html, text };
}

function contactCopy(input: { name: string; email: string; topic: string; message: string }): RenderedEmail {
  const subject = `Contact form: ${input.topic} from ${input.name}`;
  const rows: Array<[string, string]> = [
    ["Name", input.name],
    ["Email", input.email],
    ["Topic", input.topic],
  ];
  const footer = "Sent by the contact form on the FORGE website. Reply to answer the sender directly.";
  const html = layout({
    preheader: input.message.slice(0, 140),
    heading: "New contact form message",
    bodyHtml: `${keyValueTable(rows)}${paragraphs(input.message)}`,
    footerNote: footer,
  });
  const text = `New contact form message\n\n${rows.map(([label, value]) => `${label}: ${value}`).join("\n")}\n\n${input.message}${textFooter(footer)}`;
  return { subject, html, text };
}

/**
 * Sent a few days before a membership period ends. While checkout is closed
 * (§18) it invites no renewal and offers no renew button; a complimentary
 * period is never called paid.
 */
function renewalReminder(input: {
  name: string;
  planLabel: string;
  periodEnd: Date | string;
  renewUrl: string;
  checkoutOpen: boolean;
}): RenderedEmail {
  const url = safeUrl(input.renewUrl) ?? absoluteUrl("/");
  const endDate = formatDate(input.periodEnd);
  const subject = `Your FORGE membership ends on ${endDate}`;
  const next = input.checkoutOpen
    ? "FORGE never charges you automatically: to keep working on the marketplace, renew before that date."
    : "FORGE never charges you automatically. Membership checkout is not open yet, so renewal opens once payments do.";
  const intro = `${greeting(input.name)}\n\nYour FORGE membership (${input.planLabel}) ends on ${endDate}. ${next} ${AFTER_PERIOD_ENDS}`;
  const action = input.checkoutOpen ? "Renew your membership" : "Open your membership page";
  const html = layout({
    preheader: input.checkoutOpen
      ? `Your membership ends on ${endDate}. Renew to keep using the marketplace.`
      : `Your membership ends on ${endDate}.`,
    heading: "Your membership is ending soon",
    bodyHtml: `${paragraphs(intro)}${button(action, url)}${paragraphs(supportLine())}`,
    footerNote: ACCOUNT_FOOTER,
  });
  const text = `${intro}\n\n${action}:\n${url}\n\n${supportLine()}${textFooter(ACCOUNT_FOOTER)}`;
  return { subject, html, text };
}

export const emailTemplates = {
  verifyEmail,
  resetPassword,
  welcome,
  accountReady,
  notification,
  receipt,
  contactCopy,
  renewalReminder,
};

export type EmailTemplates = typeof emailTemplates;
