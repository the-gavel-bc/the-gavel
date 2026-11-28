// Cache policies shared by route handlers. Five minutes is the approved bound
// on how long a removed or hidden public image can stay visible (ADR 0016 and
// docs/security-and-permissions.md); errors are never cached.
export const NO_STORE = "private, no-store";
export const PUBLIC_IMAGE_CACHE =
  "public, max-age=300, s-maxage=300, must-revalidate, proxy-revalidate";
