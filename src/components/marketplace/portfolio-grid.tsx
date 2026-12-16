"use client";

import { useState } from "react";
import Image from "next/image";
import { ExternalLinkIcon, ImageIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatMonthYear } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PortfolioItemDTO } from "@/server/services/marketplace/types";

export interface PortfolioGridProps {
  items: PortfolioItemDTO[];
  className?: string;
}

/** How many skills a cover without an image names. */
const COVER_SKILLS = 3;

/**
 * The card's cover: the project's first image or, for a project without one
 * (every sample project), a text panel with its description and a few skills
 * instead of an empty frame. The panel repeats what the dialog shows, so it
 * is hidden from assistive technology and the button's name stays the title.
 * Every cover has the same 4:3 frame, so the cards in a row line up.
 */
function Cover({ item }: { item: PortfolioItemDTO }) {
  const image = item.images[0];
  if (!image) {
    const skills = item.skills
      .slice(0, COVER_SKILLS)
      .map((skill) => skill.name)
      .join(" · ");
    if (!item.description && !skills) {
      return (
        <span className="flex aspect-[4/3] w-full items-center justify-center bg-muted text-muted-foreground">
          <ImageIcon aria-hidden className="size-6" />
        </span>
      );
    }
    return (
      <span aria-hidden className="flex aspect-[4/3] w-full flex-col justify-between gap-3 overflow-hidden bg-muted/50 p-3 text-left">
        {item.description ? <span className="line-clamp-5 text-sm break-words text-muted-foreground">{item.description}</span> : null}
        {skills ? <span className="type-caption text-muted-foreground">{skills}</span> : null}
      </span>
    );
  }
  return (
    <Image
      src={image.url}
      alt=""
      width={480}
      height={360}
      unoptimized
      className="aspect-[4/3] w-full bg-muted object-cover transition-transform duration-200 group-hover:scale-[1.02] motion-reduce:transition-none"
    />
  );
}

/** Portfolio projects as a grid; a project opens in a dialog with all its images and details. */
export function PortfolioGrid({ items, className }: PortfolioGridProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = items.find((item) => item.id === openId) ?? null;

  return (
    <>
      <ul className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-3", className)}>
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => setOpenId(item.id)}
              className="group flex w-full flex-col overflow-hidden rounded-lg border bg-card text-left shadow-2xs transition-colors outline-none hover:border-foreground/25 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="block w-full overflow-hidden">
                <Cover item={item} />
              </span>
              <span className="block space-y-0.5 p-3">
                <span className="block truncate text-sm font-medium text-foreground">{item.title}</span>
                <span className="block text-xs text-muted-foreground">
                  {item.category?.name ?? "Project"}
                  {item.completedAt ? ` · ${formatMonthYear(item.completedAt)}` : ""}
                </span>
              </span>
              <span className="sr-only">Open project details</span>
            </button>
          </li>
        ))}
      </ul>

      <Dialog
        open={open !== null}
        onOpenChange={(next) => {
          if (!next) setOpenId(null);
        }}
      >
        {open ? (
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle className="break-words">{open.title}</DialogTitle>
              <DialogDescription>
                {[open.category?.name, open.completedAt ? `Completed ${formatMonthYear(open.completedAt)}` : null]
                  .filter(Boolean)
                  .join(" · ") || "Portfolio project"}
              </DialogDescription>
            </DialogHeader>
            {open.images.length > 0 ? (
              <ul className="grid gap-3">
                {open.images.map((image) => (
                  <li key={image.url}>
                    <Image
                      src={image.url}
                      alt={image.name}
                      width={1200}
                      height={900}
                      unoptimized
                      className="h-auto w-full rounded-md border bg-muted object-contain"
                    />
                  </li>
                ))}
              </ul>
            ) : null}
            {open.description ? (
              <p className="text-sm break-words whitespace-pre-line text-pretty text-muted-foreground">{open.description}</p>
            ) : null}
            {open.skills.length > 0 ? (
              <ul aria-label="Skills used" className="flex flex-wrap gap-1.5">
                {open.skills.map((skill) => (
                  <li key={skill.id}>
                    <Badge variant="muted" className="font-normal">
                      {skill.name}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : null}
            {open.link ? (
              <div>
                <Button asChild variant="outline" size="sm">
                  <a href={open.link} target="_blank" rel="noopener noreferrer nofollow">
                    <ExternalLinkIcon data-icon="inline-start" aria-hidden />
                    View project
                  </a>
                </Button>
              </div>
            ) : null}
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
