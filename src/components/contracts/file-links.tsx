import { ExternalLinkIcon, FileTextIcon } from "lucide-react";
import { formatBytes } from "@/components/forms/upload-rules";
import { cn } from "@/lib/utils";
import type { FileRefViewDTO } from "@/server/services/contracts/types";

/** Files on a milestone submission or a dispute, opened through the file route (it checks access). */
export function FileLinks({ files, className }: { files: FileRefViewDTO[]; className?: string }) {
  if (files.length === 0) return null;
  return (
    <ul className={cn("grid gap-2 sm:grid-cols-2", className)}>
      {files.map((file) => (
        <li key={file.file} className="min-w-0">
          <a
            href={file.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm transition-colors hover:bg-muted"
          >
            <FileTextIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
            <span className="type-caption shrink-0 text-muted-foreground">{formatBytes(file.size)}</span>
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function displayLink(link: string): string {
  try {
    const url = new URL(link);
    const path = url.pathname === "/" ? "" : url.pathname;
    return `${url.host}${path}`;
  } catch {
    return link;
  }
}

/** Links shared with a submission (outside sites, so never followed for ranking). */
export function ExternalLinks({ links, className }: { links: string[]; className?: string }) {
  if (links.length === 0) return null;
  return (
    <ul className={cn("space-y-1.5", className)}>
      {links.map((link) => (
        <li key={link} className="min-w-0">
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            className="inline-flex max-w-full items-center gap-1.5 text-sm font-medium text-foreground underline underline-offset-4 hover:text-primary-strong"
          >
            <ExternalLinkIcon aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">{displayLink(link)}</span>
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
