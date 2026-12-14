import { FileTextIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FileRefDTO } from "@/server/storage";

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** Files attached to a job or proposal, opened through the file route (access is checked there). */
export function AttachmentList({ files, className }: { files: FileRefDTO[]; className?: string }) {
  if (files.length === 0) return null;
  return (
    <ul className={cn("grid gap-2 sm:grid-cols-2", className)}>
      {files.map((file) => (
        <li key={file.file}>
          <a
            href={file.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm hover:bg-muted"
          >
            <FileTextIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
            <span className="type-caption shrink-0 text-muted-foreground">{formatSize(file.size)}</span>
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
