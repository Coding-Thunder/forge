import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { CompanyDetailsDTO, PricingOverviewDTO } from "@/server/services/public/types";
import { CompanyDetailsList, hasCompanyDetails } from "./company-details";
import { introText } from "./pricing-copy";

/** The legal name to name as the operator, when one is entered and it is more than the brand name. */
export function operatorName(company: CompanyDetailsDTO | null): string | null {
  const name = company?.legalName ?? null;
  return name && name.trim().toUpperCase() !== "FORGE" ? name : null;
}

/** "₹99 a month (₹79 for each of your first 2 monthly payments, then ₹99 a month) or ₹799 a year". */
export function priceSentence(pricing: PricingOverviewDTO): string {
  const intro = introText(pricing);
  const monthly = `${formatMoney(pricing.monthly.price)} a month${intro ? ` (${intro})` : ""}`;
  return `${monthly} or ${formatMoney(pricing.annual.price)} a year`;
}

/** The closing block of every policy page: how to reach FORGE, with the details from the settings. */
export function PolicyContact({ company, className }: { company: CompanyDetailsDTO | null; className?: string }) {
  return (
    <section aria-labelledby="policy-contact-title" className={cn("space-y-4 rounded-xl border bg-card p-5 shadow-2xs sm:p-6", className)}>
      <h2 id="policy-contact-title" className="type-title-4 text-foreground">
        Questions about this page
      </h2>
      <p className="text-muted-foreground">
        Write to us through the{" "}
        <Link href="/contact" className="font-medium text-foreground underline underline-offset-2">
          contact page
        </Link>
        {company?.supportEmail ? " or by email" : ""}. We reply by email.
      </p>
      {company && hasCompanyDetails(company) ? <CompanyDetailsList details={company} /> : null}
    </section>
  );
}
