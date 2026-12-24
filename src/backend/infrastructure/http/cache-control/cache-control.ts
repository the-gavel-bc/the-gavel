// Cache policies shared by route handlers. Five minutes is the approved bound
// on how long a removed or hidden public image can stay visible (ADR 0016 and
// docs/security-and-permissions.md); errors are never cached.
export const NO_STORE = "private, no-store";
export const PUBLIC_IMAGE_CACHE =
  "public, max-age=300, s-maxage=300, must-revalidate, proxy-revalidate";

// Finalized article assets get a new URL on replacement. A fresh response
// can be reused on reload. Neither cache gets a stale-serving window.
export const PUBLIC_ARTICLE_MEDIA_HEADERS = {
  "Cache-Control": "public, max-age=300, must-revalidate, immutable",
  "Vercel-CDN-Cache-Control": "public, max-age=300",
};
