"use client";

import { PrinterIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Opens the browser's print dialog (save as PDF from there). Hidden when printing. */
export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <Button type="button" variant="outline" onClick={() => window.print()} data-print-hidden>
      <PrinterIcon data-icon="inline-start" aria-hidden />
      {label}
    </Button>
  );
}
