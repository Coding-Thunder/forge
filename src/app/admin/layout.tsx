import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { AREA_ROLES } from "@/components/layout/nav";
import { requireRole } from "@/server/auth/viewer";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/** Admin console (ADMIN and SUPER_ADMIN). Pages still call requireRole() themselves (§12). */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const viewer = await requireRole([...AREA_ROLES.admin]);
  return (
    <AppShell area="admin" viewer={viewer}>
      {children}
    </AppShell>
  );
}
