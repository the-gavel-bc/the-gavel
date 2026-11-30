import { z } from "zod";
import { createServiceSupabaseClient } from "@/backend/infrastructure/supabase/service/service";
import { refuseCronRequest } from "@/backend/media/cron-auth/cron-auth";

// At most 20 messages arrive a day, so one batch covers a long backlog.
const batch = 1000;
const resultSchema = z.strictObject({
  ok: z.literal(true),
  deleted: z.number().int().min(0).max(batch),
});

export async function GET(request: Request): Promise<Response> {
  const refusal = refuseCronRequest(request);
  if (refusal) return refusal;
  const headers = { "Cache-Control": "no-store" };
  try {
    const { data, error } = await createServiceSupabaseClient().rpc(
      "delete_expired_reader_messages",
      { p_limit: batch },
    );
    const result = resultSchema.safeParse(data);
    if (!error && result.success)
      return Response.json(result.data, { headers });
  } catch {
    // Keep service configuration and RPC internals outside the response.
  }
  return Response.json({ ok: false }, { status: 503, headers });
}
