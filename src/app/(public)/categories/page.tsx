import type { Metadata } from "next";
import Link from "next/link";
import { LayersIcon } from "lucide-react";
import { CategoryIcon } from "@/components/marketing/category-icon";
import { openJobsLabel } from "@/components/marketing/category-tile";
import { MarketplaceAccessNote } from "@/components/marketing/marketplace-access-note";
import { SectionUnavailable } from "@/components/marketing/section-unavailable";
import { Container } from "@/components/shared/container";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { isPaymentsConfigured } from "@/lib/env";
import { buildMetadata } from "@/lib/seo";
import { getPublicViewer, listCategoryOverview, loadSafely, type CategoryOverviewDTO, type PublicSkillRefDTO } from "@/server/services/public";

export const metadata: Metadata = buildMetadata({
  title: "Categories",
  description: "Every category of work on FORGE with the skills it covers. Pick a category or a skill to find open jobs and freelancers.",
  path: "/categories",
});

/** Skills shown before "Show more" in each category. */
const VISIBLE_SKILLS = 12;

function SkillLinks({ category, skills }: { category: CategoryOverviewDTO; skills: PublicSkillRefDTO[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {skills.map((skill) => (
        <li key={skill.id}>
          <Link
            href={{ pathname: "/jobs", query: { category: category.slug, skills: skill.slug } }}
            className="inline-flex rounded-md border bg-background px-2 py-0.5 text-xs text-foreground/80 transition-colors outline-none hover:border-foreground/25 hover:text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {skill.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function CategoryCard({ category }: { category: CategoryOverviewDTO }) {
  const count = openJobsLabel(category.openJobCount);
  const visible = category.skills.slice(0, VISIBLE_SKILLS);
  const hidden = category.skills.slice(VISIBLE_SKILLS);
  const titleId = `category-${category.slug}`;
  return (
    <article id={category.slug} aria-labelledby={titleId} className="flex scroll-mt-24 flex-col gap-4 rounded-xl border bg-card p-5 shadow-2xs">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-strong">
          <CategoryIcon name={category.icon} className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 id={titleId} className="type-title-3 text-foreground">
            {category.name}
          </h2>
          {count ? <p className="type-caption text-muted-foreground">{count}</p> : null}
        </div>
      </div>
      {category.description ? <p className="text-muted-foreground">{category.description}</p> : null}
      {category.skills.length > 0 ? (
        <div className="space-y-2">
          <h3 className="type-label text-muted-foreground">Skills</h3>
          <SkillLinks category={category} skills={visible} />
          {hidden.length > 0 ? (
            <details className="group">
              <summary className="w-fit cursor-pointer list-none type-label text-foreground underline-offset-2 outline-none hover:underline focus-visible:underline [&::-webkit-details-marker]:hidden">
                <span className="group-open:hidden">Show {hidden.length} more skills</span>
                <span className="hidden group-open:inline">Show fewer skills</span>
              </summary>
              <SkillLinks category={category} skills={hidden} />
            </details>
          ) : null}
        </div>
      ) : null}
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        <Button asChild size="sm">
          <Link href={{ pathname: "/jobs", query: { category: category.slug } }}>
            Browse jobs<span className="sr-only"> in {category.name}</span>
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href={{ pathname: "/freelancers", query: { category: category.slug } }}>
            Find freelancers<span className="sr-only"> in {category.name}</span>
          </Link>
        </Button>
      </div>
    </article>
  );
}

/**
 * Categories (public, F1): every active category with its description, icon
 * and skills, and a count of open jobs only when it counts real jobs (never
 * demo data, §17). Links lead into the member marketplace.
 */
export default async function CategoriesPage() {
  const [viewer, overview] = await Promise.all([getPublicViewer(), loadSafely("categories.overview", listCategoryOverview)]);

  return (
    <Container className="py-8 md:py-12">
      <PageHeader
        title="Categories"
        description="Every kind of work on FORGE, with the skills clients ask for in each. Pick a category or a skill to see its open jobs."
      />
      <MarketplaceAccessNote viewer={viewer} checkoutOpen={isPaymentsConfigured()} className="mb-8" />
      {!overview.ok ? (
        <SectionUnavailable retryHref="/categories" />
      ) : overview.data.length === 0 ? (
        <EmptyState
          icon={LayersIcon}
          title="Categories are being set up"
          description="Categories appear here once the marketplace team has added them. Questions in the meantime? Get in touch."
          action={
            <Button asChild variant="outline">
              <Link href="/contact">Contact us</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          <nav aria-label="Jump to a category" className="flex flex-wrap gap-x-4 gap-y-1.5">
            {overview.data.map((category) => (
              <a
                key={category.id}
                href={`#${category.slug}`}
                className="type-label text-foreground/75 underline decoration-foreground/30 underline-offset-4 hover:text-foreground hover:decoration-foreground"
              >
                {category.name}
              </a>
            ))}
          </nav>
          <div className="grid gap-4 lg:grid-cols-2">
            {overview.data.map((category) => (
              <CategoryCard key={category.id} category={category} />
            ))}
          </div>
        </div>
      )}
    </Container>
  );
}
