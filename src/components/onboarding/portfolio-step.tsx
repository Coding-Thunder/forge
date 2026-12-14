"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { PortfolioProjectCard } from "@/components/profile/portfolio-project-card";
import { DeleteProjectButton } from "@/components/profile/portfolio-manager";
import { PortfolioProjectForm } from "@/components/profile/portfolio-project-form";
import { SkipStepButton, StepFooter, useStepNavigation } from "@/components/onboarding/step-controls";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ONBOARDING_PORTFOLIO_PROJECTS } from "@/lib/validation/portfolio";
import { completePortfolioStepAction } from "@/server/actions/onboarding";
import type { OwnPortfolioDTO } from "@/server/services/portfolio/types";
import type { TaxonomyOptionsDTO } from "@/server/services/profile/types";

/** Step 7 (freelancers): up to three projects inline, or skip. More can be added later on the Portfolio page. */
export function PortfolioStep({
  portfolio,
  taxonomy,
  backHref,
}: {
  portfolio: OwnPortfolioDTO;
  taxonomy: TaxonomyOptionsDTO;
  backHref: Route | null;
}) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const { run, isPending } = useStepNavigation();
  const shown = portfolio.items.slice(0, ONBOARDING_PORTFOLIO_PROJECTS);
  const canAdd = portfolio.total < ONBOARDING_PORTFOLIO_PROJECTS && !readOnly;
  const refresh = () => router.refresh();

  return (
    <div className="space-y-6">
      {shown.length > 0 ? (
        <section aria-labelledby="portfolio-added" className="space-y-3">
          <h2 id="portfolio-added" className="type-label">
            Your projects ({portfolio.total})
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {shown.map((project) => (
              <li key={project.id} className="min-w-0">
                <PortfolioProjectCard
                  project={project}
                  className="h-full"
                  actions={readOnly ? null : <DeleteProjectButton project={project} onDeleted={refresh} />}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {canAdd ? (
        <section aria-labelledby="portfolio-new" className="space-y-3 rounded-lg border p-4">
          <div>
            <h2 id="portfolio-new" className="type-label">
              {shown.length === 0 ? "Add your first project" : "Add another project"}
            </h2>
            <p className="type-caption text-muted-foreground">
              You can add {ONBOARDING_PORTFOLIO_PROJECTS - portfolio.total} more here. After setup, your Portfolio page holds up to{" "}
              {portfolio.limit} projects.
            </p>
          </div>
          <PortfolioProjectForm project={null} taxonomy={taxonomy} onSaved={refresh} />
        </section>
      ) : portfolio.total >= ONBOARDING_PORTFOLIO_PROJECTS ? (
        <p className="text-sm text-muted-foreground">
          That&apos;s {ONBOARDING_PORTFOLIO_PROJECTS} projects, a good start. Add more after setup on your Portfolio page (up to {portfolio.limit}).
        </p>
      ) : null}

      <StepFooter backHref={backHref}>
        {portfolio.total === 0 ? <SkipStepButton step={7} /> : null}
        <Button
          type="button"
          disabled={isPending || readOnly}
          aria-busy={isPending || undefined}
          onClick={() => run(() => completePortfolioStepAction({}))}
        >
          {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : null}
          Continue
        </Button>
      </StepFooter>
    </div>
  );
}
