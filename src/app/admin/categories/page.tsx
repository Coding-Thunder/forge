import type { Metadata } from "next";
import { CategoryManager } from "@/components/admin/category-manager";
import { PageHeader } from "@/components/shared/page-header";
import { requireRole } from "@/server/auth/viewer";
import { getAdminTaxonomy } from "@/server/services/taxonomy/admin";

export const metadata: Metadata = { title: "Categories and skills" };

export default async function AdminCategoriesPage() {
  const viewer = await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const taxonomy = await getAdminTaxonomy(viewer);

  return (
    <>
      <PageHeader
        title="Categories and skills"
        description="The categories and skills people choose when they post jobs and build profiles. Deactivate instead of deleting, so existing jobs and profiles keep their labels."
      />
      <CategoryManager categories={taxonomy.categories} skills={taxonomy.skills} />
    </>
  );
}
