import type * as React from "react";
import { Building2Icon, MailIcon, MapPinIcon, PhoneIcon, ReceiptTextIcon, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CompanyDetailsDTO } from "@/server/services/public/types";

interface DetailRow {
  id: string;
  label: string;
  icon: LucideIcon;
  value: React.ReactNode;
}

/** Whether any detail is known (pages hide the block otherwise). */
export function hasCompanyDetails(details: CompanyDetailsDTO): boolean {
  return Object.values(details).some((value) => value !== null);
}

function rowsOf(details: CompanyDetailsDTO): DetailRow[] {
  const rows: DetailRow[] = [];
  if (details.legalName) rows.push({ id: "legal-name", label: "Legal name", icon: Building2Icon, value: details.legalName });
  if (details.address) {
    rows.push({
      id: "address",
      label: "Registered address",
      icon: MapPinIcon,
      value: <span className="whitespace-pre-line">{details.address}</span>,
    });
  }
  if (details.gstin) rows.push({ id: "gstin", label: "GSTIN", icon: ReceiptTextIcon, value: <span className="type-figure">{details.gstin}</span> });
  if (details.supportEmail) {
    rows.push({
      id: "email",
      label: "Support email",
      icon: MailIcon,
      value: (
        <a href={`mailto:${details.supportEmail}`} className="font-medium text-foreground underline underline-offset-2">
          {details.supportEmail}
        </a>
      ),
    });
  }
  if (details.supportPhone) {
    rows.push({
      id: "phone",
      label: "Support phone",
      icon: PhoneIcon,
      value: (
        <a href={`tel:${details.supportPhone.replace(/[^\d+]/g, "")}`} className="font-medium text-foreground underline underline-offset-2">
          {details.supportPhone}
        </a>
      ),
    });
  }
  return rows;
}

/**
 * The business and support details entered in the platform settings
 * (docs/ARCHITECTURE.md §28). Only known details are listed; nothing is
 * invented. Renders nothing when no detail is known.
 */
export function CompanyDetailsList({ details, className }: { details: CompanyDetailsDTO; className?: string }) {
  const rows = rowsOf(details);
  if (rows.length === 0) return null;
  return (
    <dl className={cn("space-y-4", className)}>
      {rows.map((row) => {
        const Icon = row.icon;
        return (
          <div key={row.id} className="flex gap-3">
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0">
              <dt className="type-label text-muted-foreground">{row.label}</dt>
              <dd className="mt-0.5 break-words text-foreground">{row.value}</dd>
            </div>
          </div>
        );
      })}
    </dl>
  );
}
