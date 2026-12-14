"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LockIcon } from "lucide-react";
import type { ResolvedNavLink } from "@/components/layout/nav";
import { cn } from "@/lib/utils";

export function isPublicLinkActive(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** Primary public navigation (desktop). Links come resolved from the header (member-only ones locked, §18). */
export function PublicNavLinks({ links, className }: { links: readonly ResolvedNavLink[]; className?: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className={className}>
      <ul className="flex items-center gap-1">
        {links.map((link) => {
          const active = isPublicLinkActive(pathname, link.path);
          return (
            <li key={link.title}>
              <Link
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 type-label text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                  active && "text-foreground after:absolute after:inset-x-2.5 after:-bottom-[0.95rem] after:h-0.5 after:rounded-full after:bg-primary",
                )}
              >
                {link.title}
                {link.locked ? (
                  <>
                    <LockIcon className="size-3 opacity-70" aria-hidden />
                    <span className="sr-only"> (members only)</span>
                  </>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
