"use client";

import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { FileIcon, RotateCwIcon, UploadIcon, XIcon } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useViewer } from "@/components/layout/viewer-provider";
import { CLIENT_UPLOAD_RULES, checkUploadFile, formatBytes } from "@/components/forms/upload-rules";
import type { UploadPurpose } from "@/lib/domain/enums";
import type { FileRefDTO } from "@/server/storage";
import { cn } from "@/lib/utils";

const UPLOAD_URL = "/api/uploads";

/**
 * The uploaded file as returned by `POST /api/uploads` (`{ file: FileRefDTO }`).
 * Forms submit `file` (the File id) to their server action, which checks that
 * the file belongs to the actor and fits the purpose.
 */
export type UploadedFile = FileRefDTO;

const uploadedFileSchema = z.object({
  file: z.string().min(1),
  url: z.string().min(1),
  name: z.string(),
  size: z.number().int().nonnegative(),
  mimeType: z.string(),
}) satisfies z.ZodType<FileRefDTO>;

const successSchema = z.object({ file: uploadedFileSchema });
const failureSchema = z.object({ error: z.object({ message: z.string() }) });

interface PendingUpload {
  key: string;
  file: File;
  progress: number;
  status: "uploading" | "failed";
  error?: string;
}

function parseResponse(xhr: XMLHttpRequest): UploadedFile {
  let body: unknown = null;
  try {
    body = JSON.parse(xhr.responseText);
  } catch {
    body = null;
  }
  if (xhr.status >= 200 && xhr.status < 300) {
    const parsed = successSchema.safeParse(body);
    if (parsed.success) return parsed.data.file;
    throw new Error("The upload finished but the server response was not understood. Try again.");
  }
  const failure = failureSchema.safeParse(body);
  if (failure.success) throw new Error(failure.data.error.message);
  if (xhr.status === 413) throw new Error("This file is too large.");
  throw new Error("The upload failed. Try again.");
}

function uploadWithProgress(file: File, purpose: UploadPurpose, onProgress: (percent: number) => void) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<UploadedFile>((resolve, reject) => {
    xhr.open("POST", UPLOAD_URL);
    xhr.responseType = "text";
    xhr.setRequestHeader("accept", "application/json");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    xhr.onload = () => {
      try {
        resolve(parseResponse(xhr));
      } catch (error) {
        reject(error instanceof Error ? error : new Error("The upload failed. Try again."));
      }
    };
    xhr.onerror = () => reject(new Error("Network error. Check your connection and try again."));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    const body = new FormData();
    body.append("purpose", purpose);
    body.append("file", file);
    xhr.send(body);
  });
  return { promise, abort: () => xhr.abort() };
}

export interface FileUploadProps {
  purpose: UploadPurpose;
  /** Called once for every file that finished uploading. */
  onUploaded: (file: UploadedFile) => void;
  /** Files already attached (controlled). Without it, uploaded files are listed internally. */
  value?: UploadedFile[];
  /** Enables remove buttons on attached files. */
  onRemove?: (file: UploadedFile) => void;
  /** Total number of files allowed, including `value`. */
  maxFiles?: number;
  disabled?: boolean;
  /** Id for the file input, so an external <label htmlFor> can point at it. */
  id?: string;
  className?: string;
}

/**
 * Drag-and-drop or picker upload to `POST /api/uploads` with progress,
 * client-side size/type checks (§20) and remove/retry. The server re-checks
 * everything and sniffs the real file type.
 */
export function FileUpload({ purpose, onUploaded, value, onRemove, maxFiles = 1, disabled = false, id, className }: FileUploadProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const rule = CLIENT_UPLOAD_RULES[purpose];
  const { readOnly } = useViewer();
  const inputRef = useRef<HTMLInputElement>(null);
  const aborters = useRef(new Map<string, () => void>());
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [internalDone, setInternalDone] = useState<UploadedFile[]>([]);
  const [rejections, setRejections] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    const active = aborters.current;
    return () => {
      for (const abort of active.values()) abort();
      active.clear();
    };
  }, []);

  const attached = value ?? internalDone;
  const uploadingCount = pending.filter((item) => item.status === "uploading").length;
  const remaining = Math.max(0, maxFiles - attached.length - uploadingCount);
  const blocked = disabled || readOnly;

  function start(item: PendingUpload) {
    const { promise, abort } = uploadWithProgress(item.file, purpose, (progress) =>
      setPending((current) => current.map((entry) => (entry.key === item.key ? { ...entry, progress } : entry))),
    );
    aborters.current.set(item.key, abort);
    promise
      .then((uploaded) => {
        setPending((current) => current.filter((entry) => entry.key !== item.key));
        if (value === undefined) setInternalDone((current) => [...current, uploaded]);
        setAnnouncement(`${item.file.name} uploaded.`);
        onUploaded(uploaded);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          setPending((current) => current.filter((entry) => entry.key !== item.key));
          setAnnouncement(`Upload of ${item.file.name} cancelled.`);
          return;
        }
        const message = error instanceof Error ? error.message : "The upload failed. Try again.";
        setPending((current) =>
          current.map((entry) => (entry.key === item.key ? { ...entry, status: "failed", error: message } : entry)),
        );
        setAnnouncement(`${item.file.name} could not be uploaded. ${message}`);
      })
      .finally(() => aborters.current.delete(item.key));
  }

  function handleFiles(list: FileList | null) {
    if (!list || blocked) return;
    const files = Array.from(list);
    const problems: string[] = [];
    const accepted: PendingUpload[] = [];
    for (const file of files) {
      if (accepted.length >= remaining) {
        problems.push(`${file.name} was not added: you can attach up to ${maxFiles} ${maxFiles === 1 ? "file" : "files"}.`);
        continue;
      }
      const problem = checkUploadFile(file, purpose);
      if (problem) problems.push(problem);
      else accepted.push({ key: crypto.randomUUID(), file, progress: 0, status: "uploading" });
    }
    setRejections(problems);
    if (accepted.length > 0) {
      setPending((current) => [...current, ...accepted]);
      setAnnouncement(`Uploading ${accepted.map((item) => item.file.name).join(", ")}.`);
      accepted.forEach(start);
    }
  }

  function retry(item: PendingUpload) {
    const next: PendingUpload = { ...item, status: "uploading", progress: 0, error: undefined };
    setPending((current) => current.map((entry) => (entry.key === item.key ? next : entry)));
    start(next);
  }

  function removeAttached(file: UploadedFile) {
    if (value === undefined) setInternalDone((current) => current.filter((entry) => entry !== file));
    onRemove?.(file);
  }

  return (
    <div className={cn("space-y-2", className)}>
      {remaining > 0 ? (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            if (!blocked) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            handleFiles(event.dataTransfer.files);
          }}
          className={cn(
            "flex flex-col items-center gap-2 rounded-lg border border-dashed bg-card px-4 py-5 text-center transition-colors sm:flex-row sm:text-left",
            dragging && "border-primary bg-primary-soft/50",
            blocked && "opacity-60",
          )}
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <UploadIcon className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="type-label text-foreground">
              {blocked && readOnly ? "Uploads are disabled in support view" : maxFiles > 1 ? "Drop files here or choose them" : "Drop a file here or choose one"}
            </p>
            <p className="type-caption text-muted-foreground">
              {rule.hint}
              {maxFiles > 1 ? ` · ${remaining} of ${maxFiles} remaining` : ""}
            </p>
          </div>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            className="sr-only"
            tabIndex={-1}
            accept={[...rule.extensions, ...rule.mime].join(",")}
            multiple={remaining > 1}
            disabled={blocked}
            onChange={(event) => {
              handleFiles(event.target.files);
              event.target.value = "";
            }}
          />
          <Button type="button" variant="outline" size="sm" disabled={blocked} onClick={() => inputRef.current?.click()}>
            {maxFiles > 1 ? "Choose files" : "Choose file"}
          </Button>
        </div>
      ) : null}

      {rejections.length > 0 ? (
        <ul role="alert" className="space-y-0.5 type-caption text-destructive">
          {rejections.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}

      {pending.length > 0 || attached.length > 0 ? (
        <ul className="divide-y rounded-lg border bg-card">
          {attached.map((file) => (
            <li key={file.file} className="flex items-center gap-3 px-3 py-2.5">
              {rule.image && file.mimeType.startsWith("image/") ? (
                <Image src={file.url} alt="" width={36} height={36} unoptimized className="size-9 shrink-0 rounded-md border object-cover" />
              ) : (
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                  <FileIcon className="size-4" aria-hidden />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate type-label">{file.name}</p>
                <p className="type-caption text-muted-foreground">{formatBytes(file.size)}</p>
              </div>
              {onRemove || value === undefined ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={blocked}
                  aria-label={`Remove ${file.name}`}
                  onClick={() => removeAttached(file)}
                >
                  <XIcon aria-hidden />
                </Button>
              ) : null}
            </li>
          ))}
          {pending.map((item) => (
            <li key={item.key} className="flex items-center gap-3 px-3 py-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <FileIcon className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate type-label">{item.file.name}</p>
                {item.status === "uploading" ? (
                  <Progress value={item.progress} aria-label={`Uploading ${item.file.name}`} />
                ) : (
                  <p className="type-caption text-destructive">{item.error}</p>
                )}
              </div>
              {item.status === "failed" ? (
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Retry ${item.file.name}`} onClick={() => retry(item)}>
                  <RotateCwIcon aria-hidden />
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={item.status === "uploading" ? `Cancel upload of ${item.file.name}` : `Dismiss ${item.file.name}`}
                onClick={() => {
                  if (item.status === "uploading") aborters.current.get(item.key)?.();
                  else setPending((current) => current.filter((entry) => entry.key !== item.key));
                }}
              >
                <XIcon aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
