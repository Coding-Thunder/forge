import { cn } from "@/lib/utils";

/**
 * The small unread count on a top-bar icon button (bell, messages). Purely
 * visual: the button's accessible name carries the number ("Messages, 3 unread").
 */
export function CountBadge({ count, className }: { count: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.625rem] leading-none font-semibold text-primary-foreground ring-2 ring-background",
        className,
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
