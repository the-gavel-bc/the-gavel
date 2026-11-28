import { NO_STORE } from "@/backend/infrastructure/http/cache-control/cache-control";
import { createHash } from "node:crypto";
import { acquireImageProcessing } from "@/backend/media/image-intake/processing-gate";
import { z } from "zod";
import { getCurrentAccess } from "@/backend/auth/access/access";
import { isDraftUuid } from "@/shared/articles/draft-contract/draft-contract";
import { readMediaFile } from "@/backend/media/image-intake/media-form";
import { processArticleImage } from "@/backend/media/image-intake/image-intake";
import { createTrustedMediaClient } from "@/backend/infrastructure/supabase/media-admin/media-admin";
import { createServerSupabaseClient } from "@/backend/infrastructure/supabase/server/server";

const finalizedReceipt = z.strictObject({
  ok: z.literal(true),
  assetId: z.custom<string>(isDraftUuid),
  replayed: z.boolean(),
});
const admissionReceipt = z.union([
  z.strictObject({ ok: z.literal(true), replayed: z.boolean() }),
  z.strictObject({
    ok: z.literal(false),
    code: z.enum(["invalid_input", "forbidden", "not_found", "conflict"]),
  }),
  z.strictObject({
    ok: z.literal(false),
    code: z.literal("rate_limited"),
    retryAfter: z.number().int().min(1).max(60),
  }),
]);
function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": NO_STORE },
  });
}

function businessFailure(data: unknown): Response | null {
  const parsed = z
    .strictObject({
      ok: z.literal(false),
      code: z.enum([
        "invalid_input",
        "forbidden",
        "not_found",
        "conflict",
        "request_conflict",
      ]),
    })
    .safeParse(data);
  if (!parsed.success) return null;
  const code = parsed.data.code;
  return reply(
    code === "forbidden"
      ? 403
      : code === "not_found"
        ? 404
        : code === "invalid_input"
          ? 400
          : 409,
    parsed.data,
  );
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; assetId: string }> },
) {
  try {
    const { id: articleId, assetId } = await context.params;
    if (!isDraftUuid(articleId) || !isDraftUuid(assetId))
      return reply(404, { ok: false, code: "not_found" });
    const access = await getCurrentAccess();
    if (access.status !== "active")
      return reply(404, { ok: false, code: "not_found" });
    // Private previews use the caller's RLS-scoped client, never the service-role client.
    const client = await createServerSupabaseClient();
    const { data: asset, error } = await client
      .from("media_assets")
      .select("article_id,object_key,status")
      .eq("id", assetId)
      .maybeSingle();
    if (error) return reply(503, { ok: false, code: "unavailable" });
    if (
      !asset ||
      asset.article_id !== articleId ||
      asset.status !== "finalized"
    )
      return reply(404, { ok: false, code: "not_found" });
    const { data, error: downloadError } = await client.storage
      .from("article-media")
      .download(asset.object_key);
    if (downloadError || !data)
      return reply(503, { ok: false, code: "unavailable" });
    return new Response(data, {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": NO_STORE,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return reply(503, { ok: false, code: "unavailable" });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; assetId: string }> },
) {
  try {
    // A cookie-authenticated multipart POST gets no framework origin check, so
    // refuse a browser request that names another origin.
    const origin = request.headers.get("origin");
    if (origin !== null) {
      let sameOrigin = false;
      try {
        sameOrigin = new URL(origin).host === request.headers.get("host");
      } catch {
        // An unparseable Origin is treated as cross-origin.
      }
      if (!sameOrigin) return reply(403, { ok: false, code: "forbidden" });
    }
    const { id: articleId, assetId } = await context.params;
    if (!isDraftUuid(articleId) || !isDraftUuid(assetId))
      return reply(400, { ok: false, code: "invalid_input" });
    const access = await getCurrentAccess();
    if (access.status !== "active")
      return reply(403, { ok: false, code: "forbidden" });
    const userClient = await createServerSupabaseClient();
    const { data: asset, error } = await userClient
      .from("media_assets")
      .select("id,article_id,uploader_user_id,object_key,status")
      .eq("id", assetId)
      .maybeSingle();
    if (error) return reply(503, { ok: false, code: "unavailable" });
    if (
      !asset ||
      asset.article_id !== articleId ||
      (asset.uploader_user_id !== access.userId &&
        access.role !== "administrator")
    )
      return reply(404, { ok: false, code: "not_found" });
    if (asset.status === "finalized")
      return reply(200, { ok: true, assetId, replayed: true });
    if (asset.status !== "pending" && asset.status !== "uploading")
      return reply(409, { ok: false, code: "conflict" });

    const release = acquireImageProcessing();
    if (!release)
      return Response.json(
        { ok: false, code: "unavailable" },
        {
          status: 503,
          headers: { "Cache-Control": NO_STORE, "Retry-After": "1" },
        },
      );
    try {
      const admission = await userClient.rpc("admit_article_image_upload", {
        p_article_id: articleId,
        p_asset_id: assetId,
      });
      const checked = admissionReceipt.safeParse(admission.data);
      if (admission.error || !checked.success)
        return reply(503, { ok: false, code: "unavailable" });
      if (!checked.data.ok) {
        if (checked.data.code === "rate_limited")
          return Response.json(checked.data, {
            status: 429,
            headers: {
              "Cache-Control": NO_STORE,
              "Retry-After": String(checked.data.retryAfter),
            },
          });
        const status = {
          invalid_input: 400,
          forbidden: 403,
          not_found: 404,
          conflict: 409,
        }[checked.data.code];
        return reply(status, checked.data);
      }
      if (checked.data.replayed)
        return reply(200, { ok: true, assetId, replayed: true });
      const file = await readMediaFile(request);
      if (!file.ok)
        return reply(
          file.code === "too_large" ? 413 : file.code === "timeout" ? 408 : 400,
          file,
        );
      const processed = await processArticleImage(file.bytes, file.contentType);
      if (!processed.ok)
        return reply(processed.code === "too_large" ? 413 : 400, processed);

      const trusted = createTrustedMediaClient();
      // Recheck authority and asset state after image processing. Database claims do
      // not fence Storage writes; retained cleanup keys handle uploads that finish late.
      const { data: claim, error: claimError } = await trusted.rpc(
        "begin_article_image_upload",
        { p_actor_user_id: access.userId, p_asset_id: assetId },
      );
      if (claimError) return reply(503, { ok: false, code: "unavailable" });
      const claimFailure = businessFailure(claim);
      if (claimFailure) return claimFailure;
      const claimed = finalizedReceipt.safeParse(claim);
      if (!claimed.success || claimed.data.assetId !== assetId)
        return reply(409, { ok: false, code: "conflict" });
      const bucket = trusted.storage.from("article-media");
      const { error: uploadError } = await bucket.upload(
        asset.object_key,
        processed.bytes,
        {
          contentType: "image/webp",
          upsert: false,
          headers: { "cache-control": "no-store" },
        },
      );
      if (uploadError) {
        // A committed upload with a lost response is retryable, but never
        // replace bytes already present at this path.
        const { data: existing, error: downloadError } = await bucket.download(
          asset.object_key,
        );
        if (downloadError || !existing)
          return reply(503, { ok: false, code: "unavailable" });
        const hash = createHash("sha256")
          .update(new Uint8Array(await existing.arrayBuffer()))
          .digest("hex");
        if (hash !== processed.sha256)
          return reply(409, { ok: false, code: "conflict" });
      }
      // Finalization rechecks the actor and asset. Leave uncertain uploads in place
      // for an exact retry rather than deleting bytes that may already be committed.
      const { data, error: finalizeError } = await trusted.rpc(
        "finalize_article_image_upload",
        {
          p_actor_user_id: access.userId,
          p_asset_id: assetId,
          p_sha256: processed.sha256,
          p_byte_size: processed.bytes.byteLength,
          p_width: processed.width,
          p_height: processed.height,
        },
      );
      if (finalizeError) return reply(503, { ok: false, code: "unavailable" });
      const finalizeFailure = businessFailure(data);
      if (finalizeFailure) return finalizeFailure;
      const receipt = finalizedReceipt.safeParse(data);
      if (!receipt.success || receipt.data.assetId !== assetId)
        return reply(503, { ok: false, code: "unavailable" });
      return reply(200, receipt.data);
    } finally {
      release();
    }
  } catch {
    return reply(503, { ok: false, code: "unavailable" });
  }
}
