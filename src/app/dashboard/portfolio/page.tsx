import type { Metadata } from "next";
import Link from "next/link";
import { FolderOpenIcon, InfoIcon } from "lucide-react";
import { toRoute } from "@/components/layout/nav";
import { PortfolioProjectCard } from "@/components/profile/portfolio-project-card";
import { PortfolioManager } from "@/components/profile/portfolio-manager";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/server/auth/viewer";
import { listOwnPortfolio } from "@/server/services/portfolio/service";
import { getTaxonomyOptions } from "@/server/services/profile/read";

export const metadata: Metadata = {
  title: "Portfolio",
  robots: { index: false, follow: false },
};

/** The freelancer's portfolio (§24 `/dashboard/portfolio`, F3): up to 30 projects. Membership-exempt (§18). */
export default async function PortfolioPage() {
  const viewer = await requireRole("FREELANCER", { membership: "exempt" });
  const [portfolio, taxonomy] = await Promise.all([listOwnPortfolio(viewer), getTaxonomyOptions()]);

  return (
    <>
      <PageHeader
        title="Portfolio"
        description={`Examples of your work, shown on your profile and attachable to proposals. Up to ${portfolio.limit} projects.`}
      />
      {viewer.isDemo ? (
        <div className="space-y-4">
          <Alert variant="info">
            <InfoIcon aria-hidden />
            <AlertDescription>This is a sample account in FORGE&apos;s simulated marketplace, so its portfolio can&apos;t be changed.</AlertDescription>
          </Alert>
          {portfolio.items.length > 0 ? (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {portfolio.items.map((project) => (
                <li key={project.id} className="min-w-0">
                  <PortfolioProjectCard project={project} className="h-full" />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={FolderOpenIcon}
              title="No projects in this sample account"
              description="Browse other freelancers to see how portfolios look."
              action={
                <Button asChild variant="outline">
                  <Link href={toRoute("/freelancers")}>Browse freelancers</Link>
                </Button>
              }
            />
          )}
        </div>
      ) : (
        <PortfolioManager portfolio={portfolio} taxonomy={taxonomy} />
      )}
    </>
  );
}
