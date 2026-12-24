import { createImageProcessingGate } from "@/backend/media/image-intake/processing-gate";
import {
  NO_STORE,
  PUBLIC_ARTICLE_MEDIA_HEADERS,
} from "@/backend/infrastructure/http/cache-control/cache-control";
import { readPublicMedia } from "@/backend/public-media/public-media";
import { resizePublicImage } from "@/backend/public-media/resize-public-image";
import { parsePublicImageQuery } from "@/shared/reader/public-image/public-image";

export const dynamic = "force-dynamic";
// Bounds concurrent resizes in one process. A request that finds the gate full
// waits briefly for a slot, then gets a retryable 503. Serving the stored
// original instead is not safe: it can be up to 10 MB for a card-sized request.
const acquireResize = createImageProcessingGate(2);
const RESIZE_WAIT_MS = 2000;
async function acquireResizeSlot(): Promise<(() => void) | null> {
  const deadline = Date.now() + RESIZE_WAIT_MS;
  for (;;) {
    const release = acquireResize();
    if (release || Date.now() >= deadline) return release;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
type Context = { params: Promise<{ articleId: string; assetId: string }> };

function failure(head: boolean, status: 404 | 503, retry = false) {
  return new Response(head ? null : "Image unavailable", {
    status,
    headers: {
      ...(retry ? { "Retry-After": "1" } : {}),
      "Cache-Control": NO_STORE,
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function respond(request: Request, context: Context, head: boolean) {
  // Only a bare URL or one allowed `w` is valid, so other query strings cannot
  // create cache entries that each cost a Storage read and a resize.
  const width = parsePublicImageQuery(new URL(request.url).searchParams);
  if (width === "invalid") return failure(head, 404);
  const { articleId, assetId } = await context.params;
  // Authorization and integrity checks always run on the stored original;
  // a resized variant is derived only after they pass.
  const image = await readPublicMedia(articleId, assetId);
  if (image.kind !== "ok")
    return failure(head, image.kind === "notFound" ? 404 : 503);
  let bytes: ArrayBuffer | Uint8Array<ArrayBuffer> = image.bytes;
  if (width) {
    const release = await acquireResizeSlot();
    if (!release) return failure(head, 503, true);
    try {
      bytes = await resizePublicImage(image.bytes, width);
    } catch {
      return failure(head, 503);
    } finally {
      release();
    }
  }
  return new Response(head ? null : bytes, {
    status: 200,
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(bytes.byteLength),
      "X-Content-Type-Options": "nosniff",
      ...PUBLIC_ARTICLE_MEDIA_HEADERS,
    },
  });
}
export async function GET(request: Request, context: Context) {
  return respond(request, context, false);
}
export async function HEAD(request: Request, context: Context) {
  return respond(request, context, true);
}
