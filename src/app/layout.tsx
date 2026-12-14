import type { Metadata, Viewport } from "next";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { fontVariables } from "@/components/brand/fonts";
import { DemoEnvironmentBanner } from "@/components/layout/demo-environment-banner";
import { SupportViewBanner } from "@/components/layout/support-view-banner";
import { env } from "@/lib/env";
import "./globals.css";

/** Every route renders at request time (docs/ARCHITECTURE.md §3). */
export const dynamic = "force-dynamic";

const SITE_TITLE = "FORGE · Build. Connect. Earn.";
const SITE_DESCRIPTION =
  "FORGE is a freelance marketplace: clients post jobs, independent professionals send proposals, and both sides work through contracts and milestones.";

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(env().APP_URL),
    title: { default: SITE_TITLE, template: "%s · FORGE" },
    description: SITE_DESCRIPTION,
    applicationName: "FORGE",
    openGraph: {
      type: "website",
      siteName: "FORGE",
      locale: "en_IN",
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      url: "/",
    },
    twitter: {
      card: "summary_large_image",
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
    },
    formatDetection: { telephone: false, email: false, address: false },
  };
}

export const viewport: Viewport = {
  themeColor: "#f9fafb",
  colorScheme: "light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={fontVariables}>
      <body className="flex min-h-svh flex-col">
        <a
          href="#main-content"
          className="sr-only z-50 rounded-md bg-card px-3 py-2 font-medium shadow-md focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          Skip to content
        </a>
        <TooltipProvider delayDuration={250}>
          <DemoEnvironmentBanner />
          <SupportViewBanner />
          {children}
          <Toaster position="bottom-right" />
        </TooltipProvider>
      </body>
    </html>
  );
}
