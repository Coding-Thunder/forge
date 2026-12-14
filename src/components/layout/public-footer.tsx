import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Container } from "@/components/shared/container";
import { LockIcon } from "lucide-react";
import type { ClientViewer } from "@/components/layout/client-viewer";
import { PUBLIC_NAV, resolveNavLinks } from "@/components/layout/nav";
import { lockedNavPaths } from "@/components/layout/nav-locks";
import type { CompanyDetailsDTO } from "@/server/services/public/types";

/**
 * The business details a SUPER_ADMIN entered in /admin/settings (§28): legal
 * name, registered address, GSTIN, support email and phone. Only known
 * details are shown; nothing is invented.
 */
function BusinessDetails({ company }: { company: CompanyDetailsDTO }) {
  const address = company.address?.split(/\s*\n\s*/).filter(Boolean).join(", ") ?? null;
  const hasAny = Boolean(company.legalName || address || company.gstin || company.supportEmail || company.supportPhone);
  if (!hasAny) return null;
  return (
    <address className="flex flex-wrap gap-x-4 gap-y-1 not-italic">
      {company.legalName ? <span>{company.legalName}</span> : null}
      {address ? <span className="break-words">{address}</span> : null}
      {company.gstin ? <span>GSTIN {company.gstin}</span> : null}
      {company.supportEmail ? (
        <a href={`mailto:${company.supportEmail}`} className="underline-offset-2 hover:text-foreground hover:underline">
          {company.supportEmail}
        </a>
      ) : null}
      {company.supportPhone ? (
        <a href={`tel:${company.supportPhone.replace(/[^\d+]/g, "")}`} className="underline-offset-2 hover:text-foreground hover:underline">
          {company.supportPhone}
        </a>
      ) : null}
    </address>
  );
}

/**
 * Site footer with marketplace, company and legal links (every policy page,
 * §28) and the business details from settings; member-only links show a lock
 * for non-members (§18).
 */
export function PublicFooter({ viewer, company = null }: { viewer: ClientViewer | null; company?: CompanyDetailsDTO | null }) {
  const year = new Date().getFullYear();
  const locked = lockedNavPaths(
    viewer,
    PUBLIC_NAV.footer.flatMap((group) => group.links.map((link) => String(link.href))),
  );
  return (
    <footer className="border-t bg-sidebar" data-print-hidden>
      <Container className="grid gap-10 py-12 md:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))] md:gap-8">
        <div className="max-w-sm space-y-3">
          <Logo size={24} />
          <p className="type-title-4 text-foreground">Build. Connect. Earn.</p>
          <p className="text-muted-foreground">
            A marketplace where clients post work, independent professionals send proposals, and both sides deliver through clear
            contracts and milestones.
          </p>
        </div>
        {PUBLIC_NAV.footer.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <h2 className="type-overline text-muted-foreground">{group.title}</h2>
            <ul className="mt-3 space-y-2">
              {resolveNavLinks(group.links, locked, viewer !== null).map((link) => (
                <li key={link.title}>
                  <Link href={link.href} className="inline-flex items-center gap-1.5 text-foreground/80 transition-colors hover:text-foreground">
                    {link.title}
                    {link.locked ? (
                      <>
                        <LockIcon className="size-3 text-muted-foreground" aria-hidden />
                        <span className="sr-only"> (members only)</span>
                      </>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </Container>
      <div className="border-t">
        <Container className="flex flex-col gap-3 py-5 type-caption text-muted-foreground">
          {company ? <BusinessDetails company={company} /> : null}
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <p>© {year} FORGE. All rights reserved.</p>
            <p>Prices are shown in Indian rupees (INR).</p>
          </div>
        </Container>
      </div>
    </footer>
  );
}
