import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { InvoiceView } from "@/components/billing/invoice-view";
import { PrintButton } from "@/components/billing/print-button";
import { toRoute } from "@/components/layout/nav";
import { Button } from "@/components/ui/button";
import { can } from "@/server/auth/rbac";
import { requireViewer } from "@/server/auth/viewer";
import { NotFoundError } from "@/server/errors";
import { getInvoice } from "@/server/services/billing/invoices";
import { billingPathFor } from "@/server/services/billing/shared";
import type { InvoiceDTO } from "@/server/services/billing/types";

export const metadata: Metadata = {
  title: "Invoice",
  robots: { index: false, follow: false },
};

async function loadInvoice(viewer: Parameters<typeof getInvoice>[0], id: string): Promise<InvoiceDTO> {
  try {
    return await getInvoice(viewer, id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

/**
 * A printable invoice for its owner, or for staff who can read payments
 * (§24); staff also see the Razorpay mode it came from. Anyone else gets a 404.
 */
export default async function InvoicePage({ params }: PageProps<"/invoices/[id]">) {
  const viewer = await requireViewer({ membership: "exempt" });
  const { id } = await params;
  const invoice = await loadInvoice(viewer, id);
  const isOwner = invoice.userId === viewer.id;
  const staff = can(viewer.role, "admin.payments.read");
  const backHref = isOwner ? billingPathFor(viewer.role) : toRoute(staff ? "/admin/payments" : "/");

  return (
    <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-6 outline-none sm:px-6 sm:py-10 print:p-0">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2" data-print-hidden>
          <Button asChild variant="ghost" size="sm">
            <Link href={backHref}>
              <ArrowLeftIcon data-icon="inline-start" aria-hidden />
              {isOwner ? "Back to billing" : "Back to payments"}
            </Link>
          </Button>
          <PrintButton />
        </div>
        <InvoiceView invoice={invoice} showEnvironment={staff && !isOwner} />
      </div>
    </main>
  );
}
