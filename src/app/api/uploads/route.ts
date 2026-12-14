import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { UPLOAD_PURPOSES } from "@/lib/domain/enums";
import { routeErrorResponse } from "@/server/actions/_lib/route";
import { requireActor } from "@/server/auth/viewer";
import { AppError, ValidationError } from "@/server/errors";
import { assertSameOrigin } from "@/server/security/origin";
import { assertRateLimit } from "@/server/security/rate-limit";
import { readFormDataWithLimit } from "@/server/security/request-body";
import { MAX_UPLOAD_BYTES, storeUpload } from "@/server/storage";

/**
 * POST /api/uploads (multipart: `file`, `purpose`) → `{ file: FileRefDTO }`
 * (docs/ARCHITECTURE.md §20). Size, type and extension are checked by
 * `storeUpload`; the body itself is capped while it streams in (a declared
 * length first, then the bytes actually received, since chunked bodies have
 * no Content-Length), so oversized bodies are refused before they are parsed.
 */

/** Room for the multipart boundaries and the `purpose` field. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const purposeSchema = z.enum(UPLOAD_PURPOSES);

export async function POST(request: NextRequest): Promise<Response> {
  try {
    assertSameOrigin(request);
    // Membership depends on the purpose (§18); storeUpload enforces it once the purpose is known.
    const actor = await requireActor({ allowIncompleteOnboarding: true, membership: "exempt" });
    await assertRateLimit(`uploads:user:${actor.id}`, { limit: 30, windowSec: 600 });

    let form: FormData | null;
    try {
      form = await readFormDataWithLimit(request, MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES);
    } catch {
      throw new ValidationError("The upload could not be read. Try again.", { file: ["The upload could not be read. Try again."] });
    }
    if (form === null) {
      const message = "The file is too large to upload.";
      throw new AppError("VALIDATION", message, { status: 413, fieldErrors: { file: [message] } });
    }

    const purpose = purposeSchema.safeParse(form.get("purpose"));
    if (!purpose.success) throw new ValidationError(undefined, { purpose: ["Choose what the file is for."] });
    const file = form.get("file");
    if (!(file instanceof File)) throw new ValidationError(undefined, { file: ["Choose a file to upload."] });

    const ref = await storeUpload(actor, purpose.data, file);
    return NextResponse.json({ file: ref }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return routeErrorResponse("uploads.failed", error);
  }
}
