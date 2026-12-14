import type * as React from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface FaqItem {
  id: string;
  question: string;
  answer: React.ReactNode;
}

/**
 * Questions and answers as native disclosure widgets: keyboard accessible,
 * readable without JavaScript and present in the page for search engines.
 */
export function FaqList({ items, className }: { items: FaqItem[]; className?: string }) {
  return (
    <div className={cn("divide-y rounded-xl border bg-card shadow-2xs", className)}>
      {items.map((item) => (
        <details key={item.id} id={`faq-${item.id}`} className="group px-5 [&_summary::-webkit-details-marker]:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium text-foreground outline-none focus-visible:underline focus-visible:underline-offset-4">
            <span>{item.question}</span>
            <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
          </summary>
          <div className="space-y-2 pb-5 text-muted-foreground">{item.answer}</div>
        </details>
      ))}
    </div>
  );
}
