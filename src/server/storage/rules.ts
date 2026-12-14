import type { FileVisibility, UploadPurpose } from "@/lib/domain/enums";

/**
 * Upload rules (docs/ARCHITECTURE.md §20). The client mirror lives in
 * src/components/forms/upload-rules.ts; these are authoritative.
 */

const MB = 1024 * 1024;

export const MIME = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
  txt: "text/plain",
} as const;

export type SupportedMime = (typeof MIME)[keyof typeof MIME];

export interface UploadRule {
  maxBytes: number;
  mime: string[];
  visibility: FileVisibility;
}

const IMAGE_TYPES: readonly SupportedMime[] = [MIME.jpeg, MIME.png, MIME.webp];
const DOCUMENT_TYPES: readonly SupportedMime[] = [
  MIME.pdf,
  MIME.png,
  MIME.jpeg,
  MIME.webp,
  MIME.docx,
  MIME.xlsx,
  MIME.pptx,
  MIME.zip,
  MIME.txt,
];

function publicImages(maxMb: number): UploadRule {
  return { maxBytes: maxMb * MB, mime: [...IMAGE_TYPES], visibility: "PUBLIC" };
}

function privateDocuments(): UploadRule {
  return { maxBytes: 10 * MB, mime: [...DOCUMENT_TYPES], visibility: "PRIVATE" };
}

export const UPLOAD_RULES: Record<UploadPurpose, UploadRule> = {
  AVATAR: publicImages(2),
  COMPANY_LOGO: publicImages(2),
  PORTFOLIO_IMAGE: publicImages(5),
  JOB_ATTACHMENT: privateDocuments(),
  PROPOSAL_ATTACHMENT: privateDocuments(),
  MESSAGE_ATTACHMENT: privateDocuments(),
  DELIVERABLE: privateDocuments(),
  DISPUTE_EVIDENCE: privateDocuments(),
};

/** The largest file any purpose accepts. */
export const MAX_UPLOAD_BYTES = Math.max(...Object.values(UPLOAD_RULES).map((rule) => rule.maxBytes));

/** File name extensions accepted for each type (lowercase, without the dot). */
export const EXTENSIONS_BY_MIME: Record<SupportedMime, readonly string[]> = {
  [MIME.jpeg]: ["jpg", "jpeg"],
  [MIME.png]: ["png"],
  [MIME.webp]: ["webp"],
  [MIME.pdf]: ["pdf"],
  [MIME.docx]: ["docx"],
  [MIME.xlsx]: ["xlsx"],
  [MIME.pptx]: ["pptx"],
  [MIME.zip]: ["zip"],
  [MIME.txt]: ["txt"],
};

/** The extension a stored object gets (derived from the sniffed type, never from the upload's name). */
export const STORED_EXTENSION: Record<SupportedMime, string> = {
  [MIME.jpeg]: "jpg",
  [MIME.png]: "png",
  [MIME.webp]: "webp",
  [MIME.pdf]: "pdf",
  [MIME.docx]: "docx",
  [MIME.xlsx]: "xlsx",
  [MIME.pptx]: "pptx",
  [MIME.zip]: "zip",
  [MIME.txt]: "txt",
};

const SUPPORTED = new Set<string>(Object.values(MIME));

export function isSupportedMime(value: string): value is SupportedMime {
  return SUPPORTED.has(value);
}

export function isImageMime(value: string): boolean {
  return (IMAGE_TYPES as readonly string[]).includes(value);
}

/** Extensions a purpose accepts, e.g. ["jpg", "jpeg", "png", "webp"]. */
export function allowedExtensions(rule: UploadRule): string[] {
  const extensions = new Set<string>();
  for (const mime of rule.mime) {
    if (isSupportedMime(mime)) for (const extension of EXTENSIONS_BY_MIME[mime]) extensions.add(extension);
  }
  return [...extensions];
}

const TYPE_LABELS: Record<string, string> = {
  [MIME.jpeg]: "JPG",
  [MIME.png]: "PNG",
  [MIME.webp]: "WebP",
  [MIME.pdf]: "PDF",
  [MIME.docx]: "Word (.docx)",
  [MIME.xlsx]: "Excel (.xlsx)",
  [MIME.pptx]: "PowerPoint (.pptx)",
  [MIME.zip]: "ZIP",
  [MIME.txt]: "text (.txt)",
};

/** Human list for error messages: "JPG, PNG or WebP". */
export function describeTypes(rule: UploadRule): string {
  const labels = [...new Set(rule.mime.map((mime) => TYPE_LABELS[mime] ?? mime))];
  if (labels.length <= 1) return labels.join("");
  return `${labels.slice(0, -1).join(", ")} or ${labels[labels.length - 1]}`;
}

export function formatMegabytes(bytes: number): string {
  const value = bytes / MB;
  return `${Number.isInteger(value) ? value : value.toFixed(1)} MB`;
}
