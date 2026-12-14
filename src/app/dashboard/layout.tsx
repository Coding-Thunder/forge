import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { AREA_ROLES } from "@/components/layout/nav";
import { requireRole } from "@/server/auth/viewer";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * Freelancer area. Checks only the role (membership "exempt", §18) so the exempt
 * pages inside the area still render; every page calls requireRole() itself,
 * which requires membership by default.
 */
export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  const viewer = await requireRole([...AREA_ROLES.freelancer], { membership: "exempt" });
  return (
    <AppShell area="freelancer" viewer={viewer}>
      {children}
    </AppShell>
  );
}
