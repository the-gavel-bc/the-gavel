import {
  PROFILE_PHOTO_MAX_BYTES,
  serveStoredImage,
  text,
} from "@/backend/public-media/serve-stored-image";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ slug: string }> };

async function respond(request: Request, { params }: Context, head: boolean) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/u.test(slug) || slug.length > 180)
    return text(404, "Photo unavailable", head);
  return serveStoredImage(request, head, {
    rpc: "get_public_profile_photo",
    args: { p_slug: slug },
    label: "Photo",
    maxBytes: PROFILE_PHOTO_MAX_BYTES,
  });
}
export async function GET(request: Request, context: Context) {
  return respond(request, context, false);
}
export async function HEAD(request: Request, context: Context) {
  return respond(request, context, true);
}
