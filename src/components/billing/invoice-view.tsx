import { Money } from "@/components/shared/money";
import { SampleBadge } from "@/components/shared/sample-badge";
import { StatusBadge } from "@/components/shared/status-badge";
import { TRANSACTION_KIND_LABELS } from "@/lib/domain/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { InvoiceDTO } from "@/server/services/billing/types";

function AddressBlock({ heading, lines }: { heading: string; lines: (string | null)[] }) {
  const shown = lines.filter((line): line is string => Boolean(line && line.trim()));
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <h2 className="type-overline text-muted-foreground">{heading}</h2>
      {shown.map((line, index) => (
        <p key={`${heading}-${index}`} className={cn("break-words whitespace-pre-line", index === 0 && "font-medium text-foreground")}>
          {line}
        </p>
      ))}
    </div>
  );
}

/**
 * A printable invoice (docs/ARCHITECTURE.md §21). Staff reading payments see
 * which Razorpay mode it came from (a test-mode invoice also carries a
 * watermark that prints); members are never shown that label.
 */
export function InvoiceView({ invoice, showEnvironment = false }: { invoice: InvoiceDTO; showEnvironment?: boolean }) {
  const testMode = showEnvironment && invoice.environment === "TEST";
  return (
    <article
      aria-labelledby="invoice-heading"
      className="relative overflow-hidden rounded-lg border bg-card p-5 shadow-2xs sm:p-8 print:border-0 print:p-0 print:shadow-none"
    >
      {testMode ? (
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center select-none">
          <span className="-rotate-[24deg] text-[clamp(3rem,12vw,8rem)] font-semibold tracking-widest whitespace-nowrap text-warning/15 uppercase print:text-black/10">
            Test mode
          </span>
        </div>
      ) : null}

      <div className="relative flex flex-col gap-8">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1">
            <p className="type-overline text-muted-foreground">Invoice</p>
            <h1 id="invoice-heading" className="type-title-2 break-all">
              {invoice.number}
            </h1>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <StatusBadge kind="invoice" status={invoice.status} />
              {showEnvironment ? <StatusBadge kind="paymentEnvironment" status={invoice.environment} /> : null}
              {invoice.isDemo ? <SampleBadge /> : null}
            </div>
            {testMode ? (
              <p className="type-caption text-muted-foreground">Issued for a payment made with Razorpay test keys: no money moved.</p>
            ) : null}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 sm:text-right">
            <dt className="text-muted-foreground">Issued</dt>
            <dd>
              <time dateTime={invoice.issuedAt}>{formatDate(invoice.issuedAt)}</time>
            </dd>
            <dt className="text-muted-foreground">Paid</dt>
            <dd>
              {invoice.payment.capturedAt ? (
                <time dateTime={invoice.payment.capturedAt}>{formatDateTime(invoice.payment.capturedAt)}</time>
              ) : (
                "Not recorded"
              )}
            </dd>
            <dt className="text-muted-foreground">For</dt>
            <dd>{TRANSACTION_KIND_LABELS[invoice.payment.kind]}</dd>
          </dl>
        </header>

        <div className="grid gap-6 sm:grid-cols-2">
          <AddressBlock
            heading="From"
            lines={[invoice.seller.name, invoice.seller.address, invoice.seller.gstin ? `GSTIN ${invoice.seller.gstin}` : null]}
          />
          <AddressBlock
            heading="Billed to"
            lines={[
              invoice.billingDetails.name,
              invoice.billingDetails.companyName,
              invoice.billingDetails.email,
              invoice.billingDetails.address,
              invoice.billingDetails.gstin ? `GSTIN ${invoice.billingDetails.gstin}` : null,
            ]}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] text-left">
            <caption className="sr-only">Invoice items</caption>
            <thead>
              <tr className="border-b text-muted-foreground">
                <th scope="col" className="py-2 pr-4 font-medium">
                  Description
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Qty
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Unit price
                </th>
                <th scope="col" className="py-2 pl-4 text-right font-medium">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {invoice.lineItems.map((item, index) => (
                <tr key={`${item.description}-${index}`} className="border-b align-top">
                  <td className="py-3 pr-4">{item.description}</td>
                  <td className="px-4 py-3 text-right type-figure">{item.quantity}</td>
                  <td className="px-4 py-3 text-right">
                    <Money amount={item.unitAmount} currency={invoice.currency} />
                  </td>
                  <td className="py-3 pl-4 text-right">
                    <Money amount={item.amount} currency={invoice.currency} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1.5">
          <dt className="text-muted-foreground">Subtotal</dt>
          <dd className="text-right">
            <Money amount={invoice.subtotal} currency={invoice.currency} />
          </dd>
          {invoice.tax > 0 ? (
            <>
              <dt className="text-muted-foreground">{invoice.taxLabel ?? "Tax"}</dt>
              <dd className="text-right">
                <Money amount={invoice.tax} currency={invoice.currency} />
              </dd>
            </>
          ) : null}
          <dt className="border-t pt-2 font-medium">Total paid</dt>
          <dd className="border-t pt-2 text-right font-medium">
            <Money amount={invoice.total} currency={invoice.currency} />
          </dd>
        </dl>

        <footer className="flex flex-col gap-1 border-t pt-4 type-caption text-muted-foreground">
          <p>
            Paid through Razorpay
            {invoice.payment.razorpayPaymentId ? (
              <>
                {" "}
                (payment <span className="type-figure break-all">{invoice.payment.razorpayPaymentId}</span>)
              </>
            ) : null}
            . FORGE reference {invoice.payment.transactionId}.
          </p>
          {invoice.payment.status === "REFUNDED" ? <p>This payment was refunded in full.</p> : null}
        </footer>
      </div>
    </article>
  );
}
