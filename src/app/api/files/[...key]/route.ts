import { NextResponse, type NextRequest } from "next/server";
import { routeErrorResponse } from "@/server/actions/_lib/route";
import { getViewer } from "@/server/auth/viewer";
import { NotFoundError } from "@/server/errors";
import { isStorageKey, resolveFileDelivery } from "@/server/storage";

/**
 * GET /api/files/<key> (docs/ARCHITECTURE.md §20): PRIVATE files after
 * `assertCanReadFile`; PUBLIC files for anyone. The local driver streams the
 * bytes; S3 redirects to the public URL or a 5-minute signed URL. Responses
 * never let the browser reinterpret the content: the type comes from the
 * sniffed bytes, `nosniff` is set, everything but images downloads as an
 * attachment and the document is sandboxed.
 */

const FILE_CSP = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox";

export async function GET(_request: NextRequest, context: { params: Promise<{ key: string[] }> }): Promise<Response> {
  try {
    const { key: segments } = await context.params;
    const key = segments.join("/");
    if (!isStorageKey(key)) throw new NotFoundError("File not found.");

    const delivery = await resolveFileDelivery(await getViewer(), key);
    if (delivery.kind === "redirect") {
      const response = NextResponse.redirect(delivery.url, 307);
      response.headers.set("Cache-Control", delivery.cacheControl);
      response.headers.set("Referrer-Policy", "no-referrer");
      return response;
    }

    const contentType = delivery.mimeType === "text/plain" ? "text/plain; charset=utf-8" : delivery.mimeType;
    const headers = new Headers({
      "Content-Type": contentType,
      "Content-Length": String(delivery.body.byteLength),
      "Content-Disposition": delivery.contentDisposition,
      "Cache-Control": delivery.cacheControl,
      "Content-Security-Policy": FILE_CSP,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    if (delivery.visibility === "PRIVATE") headers.set("Cross-Origin-Resource-Policy", "same-origin");
    return new Response(new Blob([delivery.body]), { status: 200, headers });
  } catch (error) {
    return routeErrorResponse("files.read_failed", error);
  }
}
