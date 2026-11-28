import { timingSafeEqual } from "node:crypto";

// Scheduled routes run only in production, and only with the configured
// secret. Returns the refusal to send, or null when the caller may proceed.
export function refuseCronRequest(request: Request): Response | null {
  if (process.env.VERCEL_ENV !== "production")
    return new Response(null, { status: 404 });
  const secret = process.env.CRON_SECRET;
  const supplied = request.headers.get("authorization") ?? "";
  const configured = Boolean(secret && secret.length >= 32);
  const expected = configured ? `Bearer ${secret}` : "";
  const a = Buffer.from(supplied),
    b = Buffer.from(expected);
  if (!expected || a.length !== b.length || !timingSafeEqual(a, b)) {
    // One line, no values: a missing or short secret otherwise makes every
    // scheduled job fail silently with a bare 401.
    console.error(
      configured
        ? "Scheduled job refused: the request did not carry the CRON_SECRET."
        : "Scheduled job refused: CRON_SECRET is missing or shorter than 32 characters.",
    );
    return new Response(null, {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return null;
}
