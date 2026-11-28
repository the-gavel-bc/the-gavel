import {
  ABOUT_IMAGE_MAX_BYTES,
  serveStoredImage,
} from "@/backend/public-media/serve-stored-image";

export const dynamic = "force-dynamic";

const options = {
  rpc: "get_public_site_about_image",
  label: "Image",
  maxBytes: ABOUT_IMAGE_MAX_BYTES,
} as const;
export async function GET(request: Request) {
  return serveStoredImage(request, false, options);
}
export async function HEAD(request: Request) {
  return serveStoredImage(request, true, options);
}
