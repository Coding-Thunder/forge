import { describe, expect, it } from "vitest";
import { MIME } from "@/server/storage/rules";
import { isPlainText, listZipEntries, sniffMime } from "@/server/storage/sniff";
import {
  DOCX_BYTES,
  JPEG_BYTES,
  PDF_BYTES,
  PNG_BYTES,
  PPTX_BYTES,
  TEXT_BYTES,
  WEBP_BYTES,
  XLSX_BYTES,
  ZIP_BYTES,
  buildZip,
} from "./file-fixtures";

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

describe("sniffMime", () => {
  it.each([
    ["JPEG", JPEG_BYTES, MIME.jpeg],
    ["PNG", PNG_BYTES, MIME.png],
    ["WebP", WEBP_BYTES, MIME.webp],
    ["PDF", PDF_BYTES, MIME.pdf],
    ["Word", DOCX_BYTES, MIME.docx],
    ["Excel", XLSX_BYTES, MIME.xlsx],
    ["PowerPoint", PPTX_BYTES, MIME.pptx],
    ["ZIP", ZIP_BYTES, MIME.zip],
    ["empty ZIP", buildZip([]), MIME.zip],
    ["text", TEXT_BYTES, MIME.txt],
  ])("recognises %s", (_label, bytes, expected) => {
    expect(sniffMime(bytes)).toBe(expected);
  });

  it("refuses everything else", () => {
    const encoder = new TextEncoder();
    expect(sniffMime(new Uint8Array())).toBeNull();
    expect(sniffMime(Uint8Array.from([0x00, 0x01, 0x02, 0xff]))).toBeNull();
    expect(sniffMime(encoder.encode("GIF89a\u0001\u0000"))).toBeNull();
    expect(sniffMime(encoder.encode("RIFF$\u0000\u0000\u0000WAVEfmt "))).toBeNull();
    expect(sniffMime(Uint8Array.from([0x4d, 0x5a, 0x90, 0x00]))).toBeNull();
    // A ZIP signature without a readable central directory.
    expect(sniffMime(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]))).toBeNull();
  });

  it("only trusts signatures at the start of the file", () => {
    const encoder = new TextEncoder();
    expect(sniffMime(concat(encoder.encode("notes "), PDF_BYTES))).toBe(MIME.txt);
    expect(sniffMime(concat(Uint8Array.from([0x00]), PNG_BYTES))).toBeNull();
    expect(sniffMime(buildZip(["[Content_Types].xml", "report.pdf"]))).toBe(MIME.zip);
  });

  it("needs [Content_Types].xml to call a ZIP an Office file", () => {
    expect(sniffMime(buildZip(["word/document.xml"]))).toBe(MIME.zip);
  });
});

describe("listZipEntries", () => {
  it("reads names from the central directory", () => {
    expect(listZipEntries(buildZip(["a.txt", "folder/b.txt", "नोट्स.txt"]))).toEqual(["a.txt", "folder/b.txt", "नोट्स.txt"]);
  });

  it("returns null for truncated or broken archives", () => {
    const archive = buildZip(["a.txt", "b.txt"]);
    expect(listZipEntries(archive.subarray(0, archive.length - 30))).toBeNull();
    const broken = new Uint8Array(archive);
    // Corrupt the first central directory header's signature.
    const directoryStart = new DataView(broken.buffer).getUint32(broken.length - 6, true);
    broken[directoryStart] = 0;
    expect(listZipEntries(broken)).toBeNull();
    expect(listZipEntries(new Uint8Array(10))).toBeNull();
  });
});

describe("isPlainText", () => {
  it("accepts UTF-8 with ordinary whitespace and refuses control characters", () => {
    const encoder = new TextEncoder();
    expect(isPlainText(encoder.encode("Budget: ₹50,000\r\n\tPhase 1\f"))).toBe(true);
    expect(isPlainText(encoder.encode("bell\u0007"))).toBe(false);
    expect(isPlainText(encoder.encode("nul\u0000byte"))).toBe(false);
    expect(isPlainText(Uint8Array.from([0xc3, 0x28]))).toBe(false);
    expect(isPlainText(new Uint8Array())).toBe(false);
  });
});
