import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { toClientViewer } from "@/components/layout/client-viewer";
import { PATHS, toRoute } from "@/components/layout/nav";
import { PolicyLinks } from "@/components/layout/policy-links";
import { SignOutButton } from "@/components/layout/session-actions";
import { ViewerProvider } from "@/components/layout/viewer-provider";
import { requireViewer } from "@/server/auth/viewer";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/** Onboarding: a minimal header and a centred frame. Any signed-in person; onboarding may be incomplete and membership is not needed (§18). */
export default async function OnboardingLayout({ children }: LayoutProps<"/onboarding">) {
  const viewer = toClientViewer(await requireViewer({ allowIncompleteOnboarding: true, membership: "exempt" }));
  return (
    <ViewerProvider viewer={viewer}>
      <header className="border-b bg-background">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4 sm:px-6">
          <Link href={toRoute(PATHS.home)} className="rounded-md" aria-label="FORGE home">
            <Logo size={22} decorative />
          </Link>
          <div className="ml-auto flex min-w-0 items-center gap-3">
            <span className="hidden truncate type-caption text-muted-foreground sm:block">
              Signed in as <span className="font-medium text-foreground">{viewer.email}</span>
            </span>
            {viewer.supportView ? null : <SignOutButton />}
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-8 outline-none sm:px-6 sm:py-12">
        <div className="mx-auto w-full max-w-3xl">{children}</div>
      </main>
      <footer className="px-4 pb-8 sm:px-6">
        <PolicyLinks />
      </footer>
    </ViewerProvider>
  );
}
