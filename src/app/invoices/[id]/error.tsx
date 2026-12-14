"use client";

import { RouteError, type RouteErrorProps } from "@/components/layout/route-error";

/** Errors while loading an invoice: a retry and the reference for support. */
export default function InvoiceError(props: RouteErrorProps) {
  return (
    <main id="main-content" tabIndex={-1} className="flex-1 px-4 outline-none sm:px-6">
      <div className="mx-auto w-full max-w-3xl">
        <RouteError {...props} />
      </div>
    </main>
  );
}
