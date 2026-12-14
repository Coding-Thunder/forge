"use client";

import { useSyncExternalStore } from "react";
import { MegaphoneIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AnnouncementLevel } from "@/lib/domain/enums";
import { cn } from "@/lib/utils";

export interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  level: AnnouncementLevel;
}

const STORAGE_KEY = "forge:dismissed-announcements";
const CHANGE_EVENT = "forge:announcements-dismissed";
const MAX_REMEMBERED = 100;

function readStorage(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function parseDismissed(raw: string): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function dismiss(id: string) {
  const next = [id, ...parseDismissed(readStorage()).filter((value) => value !== id)].slice(0, MAX_REMEMBERED);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage is unavailable (private mode or disabled): the banner hides for this page view only.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * Dismissible announcement bars. Dismissed ids live in localStorage, so the
 * list renders only after hydration (no flash of already-dismissed items).
 */
export function AnnouncementList({ items, className }: { items: AnnouncementItem[]; className?: string }) {
  const raw = useSyncExternalStore(subscribe, readStorage, () => null);
  if (raw === null) return null;
  const dismissed = new Set(parseDismissed(raw));
  const visible = items.filter((item) => !dismissed.has(item.id));
  if (visible.length === 0) return null;

  return (
    <div className={className} data-print-hidden>
      {visible.map((item) => {
        const warning = item.level === "WARNING";
        const Icon = warning ? TriangleAlertIcon : MegaphoneIcon;
        return (
          <div
            key={item.id}
            role="region"
            aria-label="Announcement"
            className={cn("border-b", warning ? "border-warning/25 bg-warning-soft" : "border-border bg-card")}
          >
            <div className="mx-auto flex max-w-7xl items-start gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
              <Icon className={cn("mt-0.5 size-4 shrink-0", warning ? "text-warning" : "text-primary")} aria-hidden />
              <p className="min-w-0 flex-1 text-foreground">
                <span className="font-medium">{item.title}</span>{" "}
                <span className="whitespace-pre-line text-foreground/80">{item.body}</span>
              </p>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="-mr-1 shrink-0 text-muted-foreground hover:text-foreground"
                aria-label={`Dismiss announcement: ${item.title}`}
                onClick={() => dismiss(item.id)}
              >
                <XIcon aria-hidden />
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
