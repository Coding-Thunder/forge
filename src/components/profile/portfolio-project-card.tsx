import Image from "next/image";
import type * as React from "react";
import { ExternalLinkIcon, ImageIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatMonthYear } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PortfolioProjectDTO } from "@/server/services/portfolio/types";

/** A portfolio project as a card: cover image, title, category, skills, date and link. `actions` sit in the footer. */
export function PortfolioProjectCard({
  project,
  actions,
  className,
}: {
  project: PortfolioProjectDTO;
  actions?: React.ReactNode;
  className?: string;
}) {
  const cover = project.images[0];
  return (
    <article className={cn("flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card shadow-2xs", className)}>
      <div className="relative aspect-[16/9] bg-muted">
        {cover ? (
          <Image src={cover.url} alt="" fill unoptimized sizes="(min-width: 768px) 33vw, 100vw" className="object-cover" />
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground">
            <ImageIcon aria-hidden className="size-6" />
          </div>
        )}
        {project.images.length > 1 ? (
          <span className="absolute right-2 bottom-2 rounded-md bg-background/90 px-1.5 py-0.5 type-caption text-foreground">
            {project.images.length} images
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="type-label break-words text-foreground">{project.title}</h3>
        <p className="type-caption text-muted-foreground">
          {[project.category?.name, project.completedAt ? `Completed ${formatMonthYear(project.completedAt)}` : null].filter(Boolean).join(" · ") ||
            "No category or date yet"}
        </p>
        {project.description ? <p className="line-clamp-3 text-sm text-muted-foreground">{project.description}</p> : null}
        {project.skills.length > 0 ? (
          <ul aria-label="Skills used" className="flex flex-wrap gap-1">
            {project.skills.map((skill) => (
              <li key={skill.id}>
                <Badge variant="muted">{skill.name}</Badge>
              </li>
            ))}
          </ul>
        ) : null}
        {project.link ? (
          <a
            href={project.link}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="inline-flex items-center gap-1 self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            View project
            <ExternalLinkIcon aria-hidden className="size-3.5" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : null}
        {actions ? <div className="mt-auto flex flex-wrap gap-2 border-t pt-3">{actions}</div> : null}
      </div>
    </article>
  );
}
