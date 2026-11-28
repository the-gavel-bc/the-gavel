import { createPublicReaderClient } from "@/backend/infrastructure/supabase/public-reader/public-reader";
import {
  NO_STORE,
  PUBLIC_IMAGE_CACHE,
} from "@/backend/infrastructure/http/cache-control/cache-control";
import { isVersionOnlyQuery } from "@/shared/reader/public-image/public-image";

// Serve caps for stored WebP images. Keep them in step with the SQL check
// constraints: supabase/migrations/20261117030000_profile_photos.sql (photo)
// and supabase/migrations/20261124010000_site_about_image.sql (About image).
export const PROFILE_PHOTO_MAX_BYTES = 524288;
export const ABOUT_IMAGE_MAX_BYTES = 1_048_576;

export const text = (status: number, body: string, head: boolean) =>
  new Response(head ? null : body, {
    status,
    headers: {
      "Cache-Control": NO_STORE,
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });

/**
 * GET/HEAD handler body for an image stored as hex bytea behind a public RPC.
 * A query string other than one digits-only `v` is 404 before any RPC call.
 */
export async function serveStoredImage(
  request: Request,
  head: boolean,
  options: {
    rpc: "get_public_profile_photo" | "get_public_site_about_image";
    args?: { p_slug: string };
    label: string;
    maxBytes: number;
  },
) {
  const unavailable = `${options.label} unavailable`;
  if (!isVersionOnlyQuery(new URL(request.url).searchParams))
    return text(404, unavailable, head);
  try {
    const { data, error } = await createPublicReaderClient().rpc(
      options.rpc as "get_public_profile_photo",
      options.args as { p_slug: string },
    );
    if (error) return text(503, unavailable, head);
    const row = Array.isArray(data) ? data[0] : null;
    const hex = typeof row?.bytes === "string" ? row.bytes : null;
    if (!hex || !hex.startsWith("\\x")) return text(404, unavailable, head);
    const bytes = Buffer.from(hex.slice(2), "hex");
    if (bytes.byteLength < 1 || bytes.byteLength > options.maxBytes)
      return text(404, unavailable, head);
    return new Response(head ? null : bytes, {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(bytes.byteLength),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": PUBLIC_IMAGE_CACHE,
      },
    });
  } catch {
    return text(503, unavailable, head);
  }
}
