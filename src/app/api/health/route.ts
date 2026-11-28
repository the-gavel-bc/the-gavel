import { NO_STORE } from "@/backend/infrastructure/http/cache-control/cache-control";
import { createPublicReaderClient } from "@/backend/infrastructure/supabase/public-reader/public-reader";

export const dynamic = "force-dynamic";

// For an external uptime monitor: 200 when the app can read its database,
// 503 otherwise. A 200 is shared for 10 s so a burst of probes costs one read;
// a 503 is never cached. It returns no data, names no component and needs no secret.
async function respond(head: boolean) {
  let up = false;
  try {
    const { error } = await createPublicReaderClient()
      .from("sections")
      .select("id", { head: true })
      .limit(1);
    up = !error;
  } catch {
    up = false;
  }
  return new Response(head ? null : up ? "ok" : "unavailable", {
    status: up ? 200 : 503,
    headers: {
      "Cache-Control": up ? "public, s-maxage=10" : NO_STORE,
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export async function GET() {
  return respond(false);
}
export async function HEAD() {
  return respond(true);
}
