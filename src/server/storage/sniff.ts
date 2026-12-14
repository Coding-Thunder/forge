import { MIME, type SupportedMime } from "./rules";

/**
 * Content type detection from the file's bytes (never from the browser's
 * `type` or the file name). Recognises exactly the types FORGE accepts;
 * anything else is `null`.
 *
 * - Images and PDF by their signatures at the start of the file.
 * - ZIP archives by signature; Word, Excel and PowerPoint (OOXML) files are
 *   ZIP archives told apart by their central directory entries
 *   (`[Content_Types].xml` plus a `word/`, `xl/` or `ppt/` folder).
 * - Plain text when the bytes are valid UTF-8 without control characters
 *   other than tab, line feed, form feed and carriage return.
 */

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;
const ZIP_LOCAL_HEADER = [0x50, 0x4b, 0x03, 0x04] as const;
const ZIP_EMPTY_ARCHIVE = [0x50, 0x4b, 0x05, 0x06] as const;
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // "%PDF-"

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const EOCD_MIN_LENGTH = 22;
const MAX_ZIP_COMMENT = 0xffff;
const MAX_ZIP_ENTRIES = 20_000;

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000e-\u001f\u007f]/;

function hasBytes(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[offset + index] !== signature[index]) return false;
  }
  return true;
}

function ascii(text: string): number[] {
  return Array.from(text, (character) => character.charCodeAt(0));
}

function readUInt16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function readUInt32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8) | ((bytes[offset + 2] ?? 0) << 16)) + (bytes[offset + 3] ?? 0) * 0x1000000;
}

/**
 * Entry names from a ZIP archive's central directory, or null when the
 * archive is malformed. Nothing is decompressed.
 */
export function listZipEntries(bytes: Uint8Array): string[] | null {
  const lowest = Math.max(0, bytes.length - EOCD_MIN_LENGTH - MAX_ZIP_COMMENT);
  const decoder = new TextDecoder("utf-8");
  for (let eocd = bytes.length - EOCD_MIN_LENGTH; eocd >= lowest; eocd -= 1) {
    if (readUInt32(bytes, eocd) !== EOCD_SIGNATURE) continue;
    const entryCount = readUInt16(bytes, eocd + 10);
    const directorySize = readUInt32(bytes, eocd + 12);
    const directoryStart = readUInt32(bytes, eocd + 16);
    if (directoryStart + directorySize > eocd) continue;

    const names: string[] = [];
    let cursor = directoryStart;
    for (let index = 0; index < entryCount && index < MAX_ZIP_ENTRIES; index += 1) {
      if (cursor + 46 > eocd || readUInt32(bytes, cursor) !== CENTRAL_HEADER_SIGNATURE) return null;
      const nameLength = readUInt16(bytes, cursor + 28);
      const extraLength = readUInt16(bytes, cursor + 30);
      const commentLength = readUInt16(bytes, cursor + 32);
      const nameStart = cursor + 46;
      if (nameStart + nameLength > eocd) return null;
      names.push(decoder.decode(bytes.subarray(nameStart, nameStart + nameLength)));
      cursor = nameStart + nameLength + extraLength + commentLength;
    }
    return names;
  }
  return null;
}

function zipType(bytes: Uint8Array): SupportedMime | null {
  const names = listZipEntries(bytes);
  if (!names) return null;
  if (names.includes("[Content_Types].xml")) {
    if (names.some((name) => name.startsWith("word/"))) return MIME.docx;
    if (names.some((name) => name.startsWith("xl/"))) return MIME.xlsx;
    if (names.some((name) => name.startsWith("ppt/"))) return MIME.pptx;
  }
  return MIME.zip;
}

export function isPlainText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return false;
  }
  return !CONTROL_CHARACTERS.test(text);
}

/** The supported type of these bytes, or null when FORGE does not accept them. */
export function sniffMime(bytes: Uint8Array): SupportedMime | null {
  if (hasBytes(bytes, JPEG_SIGNATURE)) return MIME.jpeg;
  if (hasBytes(bytes, PNG_SIGNATURE)) return MIME.png;
  if (hasBytes(bytes, ascii("RIFF")) && hasBytes(bytes, ascii("WEBP"), 8)) return MIME.webp;
  if (hasBytes(bytes, PDF_SIGNATURE)) return MIME.pdf;
  if (hasBytes(bytes, ZIP_LOCAL_HEADER) || hasBytes(bytes, ZIP_EMPTY_ARCHIVE)) return zipType(bytes);
  if (isPlainText(bytes)) return MIME.txt;
  return null;
}
