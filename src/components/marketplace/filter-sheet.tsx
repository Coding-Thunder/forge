"use client";

import { useState } from "react";
import type * as React from "react";
import { SlidersHorizontalIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

export interface FilterSheetProps {
  /** Number of active filters, shown on the button. */
  activeCount: number;
  title?: string;
  description?: string;
  children: React.ReactNode;
  /** Screen width from which the sidebar shows the filters instead (the button hides). */
  hideFrom?: "lg" | "xl";
  className?: string;
}

/**
 * The filter panel on small screens: a "Filters" button that opens the same
 * controls in a sheet. Results update behind the sheet as filters change.
 */
export function FilterSheet({
  activeCount,
  title = "Filters",
  description = "Results update as you change filters.",
  children,
  hideFrom = "lg",
  className,
}: FilterSheetProps) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" className={cn(hideFrom === "xl" ? "xl:hidden" : "lg:hidden", className)}>
          <SlidersHorizontalIcon data-icon="inline-start" aria-hidden />
          Filters
          {activeCount > 0 ? (
            <Badge variant="ember" className="ml-0.5 h-4.5 min-w-4.5 px-1 tabular-nums">
              <span className="sr-only">, active: </span>
              {activeCount}
            </Badge>
          ) : null}
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-[min(22rem,100vw)] gap-0 p-0 sm:max-w-sm">
        <SheetHeader className="border-b px-4 py-3">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
        <SheetFooter className="border-t px-4 py-3">
          <Button type="button" onClick={() => setOpen(false)}>
            Show results
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
