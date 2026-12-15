import Link from "next/link";
import { PATHS, toRoute } from "@/components/layout/nav";
import { cn } from "@/lib/utils";

const LINKS = [
  { label: "Pricing", href: PATHS.pricing },
  { label: "About", href: PATHS.about },
  { label: "Terms", href: PATHS.terms },
  { label: "Privacy", href: PATHS.privacy },
  { label: "Refund policy", href: PATHS.refundPolicy },
  { label: "Shipping and delivery", href: PATHS.shippingPolicy },
  { label: "Contact", href: PATHS.contact },
] as const;

/**
 * The compact footer of pages without the site footer (sign-in and
 * registration, setup, membership checkout, 404 and 403): the policies and
 * contact page stay one click away everywhere (§28).
 */
export function PolicyLinks({ className }: { className?: string }) {
  return (
    <nav
      aria-label="Company and policies"
      className={cn("flex flex-wrap items-center justify-center gap-x-4 gap-y-1 type-caption text-muted-foreground", className)}
    >
      {LINKS.map((link) => (
        <Link key={link.href} href={toRoute(link.href)} className="hover:text-foreground">
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
