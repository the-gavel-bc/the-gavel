"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentAccess } from "@/backend/auth/access/access";
import { createServerSupabaseClient } from "@/backend/infrastructure/supabase/server/server";
import { hasUnsupportedDisplayCharacter } from "@/shared/validation/display-text/display-text";
import { isDraftUuid } from "@/shared/articles/draft-contract/draft-contract";

// Codes the database can return; "unavailable" is added for everything else.
const known = [
  "invalid_input",
  "forbidden",
  "not_found",
  "conflict",
  "request_conflict",
  "rate_limited",
  "retryable",
] as const;

export type CorrectionResult =
  | { ok: true; changed: boolean }
  | { ok: false; code: (typeof known)[number] | "unavailable" };

// SQL char_length counts code points, not UTF-16 units.
const length = (value: string) => Array.from(value).length;

const commandSchema = z.strictObject({
  articleId: z.custom<string>(isDraftUuid),
  requestId: z.custom<string>(isDraftUuid),
  // What the editor loaded; null when the article had no correction.
  expectedCorrection: z
    .string()
    .refine((value) => length(value) <= 2000)
    .nullable(),
  // Blank clears the correction. Same text rules as the database.
  correction: z
    .string()
    .refine((value) => length(value) <= 4000)
    .refine((value) => {
      const text = value.trim();
      return (
        length(text) <= 2000 &&
        !/[<>]/u.test(text) &&
        !/[\p{Cc}]/u.test(text.replace(/[\n\t]/gu, "")) &&
        !hasUnsupportedDisplayCharacter(text)
      );
    }),
});
export type CorrectionCommand = z.infer<typeof commandSchema>;

// Editors and administrators only; the database decides per article.
export async function saveArticleCorrectionAction(
  command: CorrectionCommand,
): Promise<CorrectionResult> {
  const parsed = commandSchema.safeParse(command);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  try {
    const access = await getCurrentAccess();
    if (
      access.status !== "active" ||
      (access.role !== "editor" && access.role !== "administrator")
    )
      return { ok: false, code: "forbidden" };
    const client = await createServerSupabaseClient();
    const { data, error } = await client.rpc("set_article_correction", {
      p_article_id: parsed.data.articleId,
      p_expected_correction: parsed.data.expectedCorrection as string,
      p_request_id: parsed.data.requestId,
      // Trim with JavaScript's rules before sending: the database trims fewer
      // characters, and a trailing Unicode space would fail its check.
      p_correction: parsed.data.correction.trim(),
    });
    if (error) {
      // SQLSTATE only; never log the correction text.
      console.error("Article correction RPC failed.", { code: error.code });
      return { ok: false, code: "unavailable" };
    }
    if (typeof data !== "object" || data === null || !("ok" in data))
      return { ok: false, code: "unavailable" };
    if (data.ok === true) {
      revalidatePath(`/dashboard/articles/${parsed.data.articleId}`);
      return { ok: true, changed: "changed" in data && data.changed === true };
    }
    const code = "code" in data ? data.code : null;
    return {
      ok: false,
      code: known.find((value) => value === code) ?? "unavailable",
    };
  } catch (error) {
    console.error("Article correction failed.", {
      name: error instanceof Error ? error.name : "unknown",
    });
    return { ok: false, code: "unavailable" };
  }
}
