import Link from "next/link";
import { CircleAlertIcon, CircleCheckIcon, CreditCardIcon } from "lucide-react";
import { adminHref } from "@/components/admin/href";
import { CopyButton } from "@/components/shared/copy-button";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Section } from "@/components/shared/section";
import { StatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { formatDateTime, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PaymentConfigurationDTO } from "@/server/services/admin/payments";

/**
 * "Payment configuration" (§21): Razorpay state with the next step, key mode
 * (never the key), webhook secret presence, the webhook URL and events, the
 * last webhook and captured payments by environment.
 */
export function PaymentConfigurationPanel({ config }: { config: PaymentConfigurationDTO }) {
  const ready = config.state === "ready";
  return (
    <Section
      variant="card"
      title="Payment configuration"
      description="Read from this deployment's environment. Keys are never shown."
      actions={
        <ToneBadge tone={ready ? "success" : "warning"}>{ready ? "Checkout open" : "Checkout closed"}</ToneBadge>
      }
    >
      <div className="space-y-5">
        <div
          className={cn(
            "flex gap-3 rounded-lg border p-3",
            ready ? "border-success/30 bg-success-soft" : "border-warning/30 bg-warning-soft",
          )}
        >
          {ready ? (
            <CircleCheckIcon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          ) : (
            <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          )}
          <div className="min-w-0 space-y-1">
            <p className="font-medium text-foreground">{config.title}</p>
            <p className="text-muted-foreground">{config.explanation}</p>
            {config.nextStep ? (
              <p className="text-foreground">
                <span className="font-medium">Next step: </span>
                {config.nextStep}
              </p>
            ) : null}
          </div>
        </div>
        <KeyValueList
          layout="grid"
          columns={2}
          items={[
            {
              label: "Key mode",
              value: config.keyMode ? (config.keyMode === "live" ? "Live keys" : "Test keys") : "No keys",
            },
            { label: "Webhook secret", value: config.webhookSecretSet ? "Set" : "Not set" },
            {
              label: "Last webhook received",
              value: config.lastWebhook ? (
                <span className="flex flex-wrap items-center gap-2">
                  <span>{config.lastWebhook.event}</span>
                  {config.lastWebhook.status ? (
                    <StatusBadge kind="webhookEvent" status={config.lastWebhook.status} />
                  ) : (
                    <ToneBadge tone="neutral">Not processed</ToneBadge>
                  )}
                </span>
              ) : (
                "None yet"
              ),
              hint: config.lastWebhook ? formatDateTime(config.lastWebhook.receivedAt) : undefined,
            },
            {
              label: "Captured payments",
              value: config.testModeVisible
                ? `${formatNumber(config.capturedPayments.LIVE)} live · ${formatNumber(config.capturedPayments.TEST)} test`
                : `${formatNumber(config.capturedPayments.LIVE)} live`,
              hint: config.testModeVisible ? "Genuine records only. Live and test payments are never added together." : "Genuine records only.",
            },
          ]}
        />
        <div className="space-y-2">
          <p className="type-label text-foreground">Webhook to register in the Razorpay dashboard</p>
          <div className="flex min-w-0 items-center gap-2 rounded-md border bg-muted/40 px-3 py-2">
            <code className="min-w-0 flex-1 truncate font-mono text-sm">{config.webhookUrl}</code>
            <CopyButton value={config.webhookUrl} label="Copy webhook URL" />
          </div>
          <p className="type-caption text-muted-foreground">
            Enable these events: {config.webhookEvents.join(", ")}. Use the same secret as RAZORPAY_WEBHOOK_SECRET.
          </p>
        </div>
      </div>
    </Section>
  );
}

/** One line for /admin linking to the full panel (and saying when payments wait for review). */
export function PaymentConfigurationSummary({ config }: { config: PaymentConfigurationDTO }) {
  // "Checkout is open" and "Checkout is not open yet" already say it; the other states get a "Checkout closed" badge.
  const titleSaysCheckout = config.state === "ready" || config.state === "checkout-closed";
  return (
    <Link
      href={adminHref("/admin/payments")}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-card px-4 py-3 text-sm transition-colors hover:bg-muted/50"
    >
      <CreditCardIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      {/* Each state title reads on its own ("Payments are not configured", "Checkout is not open yet"). */}
      <span className="font-medium text-foreground">{config.title}</span>
      {titleSaysCheckout ? null : <ToneBadge tone="warning">Checkout closed</ToneBadge>}
      <span className="text-muted-foreground">
        {config.keyMode ? (config.keyMode === "live" ? "Live keys" : "Test keys") : "No keys"} · webhook secret{" "}
        {config.webhookSecretSet ? "set" : "not set"}
      </span>
      {config.paymentsToReview > 0 ? (
        <ToneBadge tone="warning">
          {config.paymentsToReview === 1 ? "1 payment needs review" : `${formatNumber(config.paymentsToReview)} payments need review`}
        </ToneBadge>
      ) : null}
      <span className="ml-auto font-medium text-primary-strong">View configuration</span>
    </Link>
  );
}
