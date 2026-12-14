import "server-only";

/**
 * Capped request-body reads for the route handlers that need a whole body in
 * memory (POST /api/uploads, the Razorpay webhook).
 *
 * `request.formData()` and `request.text()` buffer everything the client
 * sends. A declared Content-Length can be checked first, but a chunked body
 * has none, so the cap has to apply while the body streams in: reading stops
 * (and the rest of the stream is cancelled) as soon as it grows past the
 * limit.
 */

/**
 * The body's bytes, or null when it is larger than `maxBytes`. A declared
 * Content-Length over the limit is refused without reading anything (the
 * caller's error response still reaches the client). A body that grows past
 * the limit while streaming is cancelled, which also closes the connection:
 * only a chunked body (sent without a Content-Length) gets there.
 */
export async function readBodyWithLimit(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > maxBytes) return null;
  if (!request.body) return new Uint8Array(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/** The body as UTF-8 text (exactly what `request.text()` returns), or null when it is larger than `maxBytes`. */
export async function readTextWithLimit(request: Request, maxBytes: number): Promise<string | null> {
  const body = await readBodyWithLimit(request, maxBytes);
  return body === null ? null : new TextDecoder().decode(body);
}

/** Parses a multipart or urlencoded body of at most `maxBytes` (null when larger). Throws like `request.formData()` on a malformed body. */
export async function readFormDataWithLimit(request: Request, maxBytes: number): Promise<FormData | null> {
  const body = await readBodyWithLimit(request, maxBytes);
  if (body === null) return null;
  const contentType = request.headers.get("content-type") ?? "";
  return new Response(body, { headers: { "content-type": contentType } }).formData();
}
