// What: small, valid files for E2E uploads, built in memory: a PNG image (avatars, logos, portfolio images) and a plain-text document (attachments, deliverables).
// Inputs: a name and, for images, a size and an RGB colour.
// Outputs: Playwright file payloads ({ name, mimeType, buffer }) for setInputFiles / FileChooser.setFiles.
import { deflateSync } from "node:zlib";

export interface FilePayload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typed = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([length, typed, crc]);
}

/** A solid-colour RGB PNG (valid magic bytes, so the server's sniffing accepts it). */
export function pngFile(name = "picture.png", options: { size?: number; rgb?: [number, number, number] } = {}): FilePayload {
  const size = options.size ?? 48;
  const [r, g, b] = options.rgb ?? [214, 92, 46];
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB
  const row = Buffer.alloc(1 + size * 3);
  for (let x = 0; x < size; x += 1) {
    row[1 + x * 3] = r;
    row[2 + x * 3] = g;
    row[3 + x * 3] = b;
  }
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return { name, mimeType: "image/png", buffer };
}

/** A plain-text document (accepted for attachments and deliverables). */
export function textFile(name = "notes.txt", text = "FORGE end-to-end test document.\n"): FilePayload {
  return { name, mimeType: "text/plain", buffer: Buffer.from(text, "utf8") };
}
