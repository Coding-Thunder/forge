"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LockIcon, MenuIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Logo } from "@/components/brand/logo";
import { UserAvatar } from "@/components/shared/user-avatar";
import type { ClientViewer } from "@/components/layout/client-viewer";
import { PUBLIC_NAV, dashboardHrefFor, dashboardLabelFor, type ResolvedNavLink } from "@/components/layout/nav";
import { isPublicLinkActive } from "@/components/layout/public-nav-links";
import { useSignOut } from "@/components/layout/session-actions";
import { cn } from "@/lib/utils";

/** Public navigation for small screens, in a sheet. Links come resolved from the header (member-only ones locked, §18). */
export function MobileNav({
  viewer,
  links,
  checkoutOpen,
  className,
}: {
  viewer: ClientViewer | null;
  links: readonly ResolvedNavLink[];
  /** New membership checkouts can start (§21); decides the dashboard link's wording. */
  checkoutOpen: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const { signOut, isPending } = useSignOut();
  const close = () => setOpen(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className={className} aria-label="Open menu">
          <MenuIcon aria-hidden />
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-[min(20rem,88vw)] gap-0 p-0">
        <SheetHeader className="border-b px-4 py-3.5">
          <SheetTitle asChild>
            <div>
              <Logo size={22} />
            </div>
          </SheetTitle>
          <SheetDescription className="sr-only">Site navigation</SheetDescription>
        </SheetHeader>
        <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-3">
          <ul className="space-y-0.5">
            {links.map((link) => {
              const active = isPublicLinkActive(pathname, link.path);
              return (
                <li key={link.title}>
                  <Link
                    href={link.href}
                    onClick={close}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-3 py-2.5 type-body-lg font-medium text-foreground/85 hover:bg-muted",
                      active && "bg-muted text-foreground",
                    )}
                  >
                    {link.title}
                    {link.locked ? (
                      <>
                        <LockIcon className="size-3.5 text-muted-foreground" aria-hidden />
                        <span className="sr-only"> (members only)</span>
                      </>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="space-y-2 border-t p-4">
          {viewer ? (
            <>
              <div className="flex items-center gap-2.5 pb-1">
                <UserAvatar name={viewer.fullName} src={viewer.avatarUrl} seed={viewer.id} size="md" />
                <div className="min-w-0">
                  <p className="truncate font-medium">{viewer.fullName}</p>
                  <p className="truncate type-caption text-muted-foreground">{viewer.email}</p>
                </div>
              </div>
              <Button asChild className="w-full">
                <Link href={dashboardHrefFor(viewer)} onClick={close}>
                  {dashboardLabelFor(viewer, { checkoutOpen })}
                </Link>
              </Button>
              {viewer.supportView ? null : (
                <Button type="button" variant="outline" className="w-full" onClick={signOut} disabled={isPending}>
                  Sign out
                </Button>
              )}
            </>
          ) : (
            <>
              <Button asChild className="w-full">
                <Link href={PUBLIC_NAV.register} onClick={close}>
                  Create account
                </Link>
              </Button>
              <Button asChild variant="outline" className="w-full">
                <Link href={PUBLIC_NAV.login} onClick={close}>
                  Sign in
                </Link>
              </Button>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
