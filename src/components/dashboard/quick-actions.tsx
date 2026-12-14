import Link from "next/link";
import type { Route } from "next";
import { ChevronRightIcon, type LucideIcon } from "lucide-react";
import { Section } from "@/components/shared/section";

export interface QuickAction {
  label: string;
  description: string;
  href: Route;
  icon: LucideIcon;
}

/** The next steps that matter most for the account, as plain links. */
export function QuickActions({ actions }: { actions: QuickAction[] }) {
  if (actions.length === 0) return null;
  return (
    <Section variant="card" flush title="Quick actions">
      <ul className="divide-y">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <li key={action.label}>
              <Link
                href={action.href}
                className="group/action flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-foreground">{action.label}</span>
                  <span className="type-caption block text-muted-foreground">{action.description}</span>
                </span>
                <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover/action:translate-x-0.5" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
