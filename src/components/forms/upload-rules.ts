import type { UploadPurpose } from "@/lib/domain/enums";

/**
 * Client-side mirror of the upload rules in docs/ARCHITECTURE.md §20, used to
 * reject obviously wrong files before uploading. The server is authoritative:
 * it enforces the same limits and sniffs the real type from the file's bytes.
 */
export interface ClientUploadRule {
  maxBytes: number;
  /** File extensions accepted (lowercase, with the dot). */
  extensions: readonly string[];
  /** MIME types for the file picker's `accept` attribute. */
  mime: readonly string[];
  /** Human description for hints: "JPG, PNG or WebP, up to 2 MB". */
  hint: string;
  image: boolean;
}

const MB = 1024 * 1024;

const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"] as const;
const IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
const DOCUMENT_EXTENSIONS = [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".docx", ".xlsx", ".pptx", ".zip", ".txt"] as const;
const DOCUMENT_MIME = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip",
  "text/plain",
] as const;

const imageRule = (maxMb: number): ClientUploadRule => ({
  maxBytes: maxMb * MB,
  extensions: IMAGE_EXTENSIONS,
  mime: IMAGE_MIME,
  hint: `JPG, PNG or WebP, up to ${maxMb} MB`,
  image: true,
});

const documentRule: ClientUploadRule = {
  maxBytes: 10 * MB,
  extensions: DOCUMENT_EXTENSIONS,
  mime: DOCUMENT_MIME,
  hint: "PDF, images, Word, Excel, PowerPoint, ZIP or text, up to 10 MB",
  image: false,
};

export const CLIENT_UPLOAD_RULES: Record<UploadPurpose, ClientUploadRule> = {
  AVATAR: imageRule(2),
  COMPANY_LOGO: imageRule(2),
  PORTFOLIO_IMAGE: imageRule(5),
  JOB_ATTACHMENT: documentRule,
  PROPOSAL_ATTACHMENT: documentRule,
  MESSAGE_ATTACHMENT: documentRule,
  DELIVERABLE: documentRule,
  DISPUTE_EVIDENCE: documentRule,
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`;
}

/** Returns a message explaining why the file cannot be uploaded, or null when it looks acceptable. */
export function checkUploadFile(file: { name: string; size: number }, purpose: UploadPurpose): string | null {
  const rule = CLIENT_UPLOAD_RULES[purpose];
  const dot = file.name.lastIndexOf(".");
  const extension = dot >= 0 ? file.name.slice(dot).toLowerCase() : "";
  if (!rule.extensions.includes(extension)) return `${file.name} is not a supported file type. Use ${rule.hint.split(", up to")[0]}.`;
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > rule.maxBytes) return `${file.name} is ${formatBytes(file.size)}. The limit is ${formatBytes(rule.maxBytes)}.`;
  return null;
}
