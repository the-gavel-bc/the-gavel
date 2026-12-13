import "server-only";

import { cache } from "react";
import { z } from "zod";
import { createPublicReaderClient } from "@/backend/infrastructure/supabase/public-reader/public-reader";
import {
  isDraftUuid,
  isValidDraftDocument,
  type DraftDocument,
} from "@/shared/articles/draft-contract/draft-contract";

const slug = z
  .string()
  .min(1)
  .max(180)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const id = z.string().refine(isDraftUuid);
// PostgreSQL char_length counts Unicode code points, not UTF-16 code units.
const text = (max: number, min = 0) =>
  z.string().refine((value) => {
    const length = Array.from(value).length;
    return length >= min && length <= max;
  });
const taxonomy = z.strictObject({
  id,
  name: text(120, 1),
  slug: slug.max(120),
});
const image = {
  id,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
};
const articleSchema = z.strictObject({
  id,
  slug,
  title: text(240, 1),
  excerpt: text(600).nullable(),
  metaDescription: text(320).nullable(),
  publishedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value))),
  content: z.custom<DraftDocument>(
    (value) => value !== null && isValidDraftDocument(value),
  ),
  section: taxonomy,
  owner: z.strictObject({
    displayName: text(120, 1),
    slug: slug.nullable(),
    biography: text(5000).nullable(),
    // Still returned by the database; the reader page no longer uses it.
    photoUpdatedAt: z
      .string()
      .refine((value) => !Number.isNaN(Date.parse(value)))
      .nullable()
      .optional(),
  }),
  categories: z.array(taxonomy).max(32),
  tags: z.array(taxonomy).max(64),
  contributors: z
    .array(
      z.strictObject({
        displayName: text(120, 1),
        // Credit-only people have no author page, so no slug.
        slug: slug.nullable(),
        role: z.enum(["writer", "editor", "creative"]),
        displayOrder: z.number().int().nonnegative(),
      }),
    )
    .max(32),
  mainImage: z
    .strictObject({
      ...image,
      alt: text(240, 1),
      credit: text(240, 1),
      caption: text(400, 1).nullable(),
    })
    .nullable(),
  bodyImages: z.array(z.strictObject(image)).max(5000),
  correction: text(2000, 1).nullable().optional(),
  correctedAt: z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)))
    .nullable()
    .optional(),
});
const resultSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("notFound") }),
  z.strictObject({ kind: z.literal("unavailable") }),
  z.strictObject({ kind: z.literal("ok"), article: articleSchema }),
]);
export type PublicArticle = z.infer<typeof articleSchema>;
export type PublicArticleResult = z.infer<typeof resultSchema>;

export async function getPublicArticle(
  articleSlug: string,
): Promise<PublicArticleResult> {
  if (!slug.safeParse(articleSlug).success) return { kind: "notFound" };
  try {
    const { data, error } = await createPublicReaderClient().rpc(
      "get_public_article",
      { p_slug: articleSlug },
    );
    if (error) return { kind: "unavailable" };
    const result = resultSchema.safeParse(data);
    if (!result.success) return { kind: "unavailable" };
    if (result.data.kind === "ok") {
      // The database already removes image names; this is a second layer.
      stripImageNames(result.data.article.content);
      // Biographies come from the byline's profiles, not the owner's photo.
      delete result.data.article.owner.photoUpdatedAt;
    }
    return result.data;
  } catch {
    return { kind: "unavailable" };
  }
}

// The stored file name of an image is for the editor only; readers never see
// it, so drop it from the content handed to the page.
function stripImageNames(node: unknown): void {
  if (typeof node !== "object" || node === null) return;
  const record = node as { type?: unknown; attrs?: unknown; content?: unknown };
  if (
    record.type === "image" &&
    typeof record.attrs === "object" &&
    record.attrs !== null
  )
    delete (record.attrs as Record<string, unknown>).name;
  if (Array.isArray(record.content)) record.content.forEach(stripImageNames);
  else if (record.type === "doc" || "document" in record) {
    // The content root wraps the document node.
    stripImageNames((record as { document?: unknown }).document);
  }
}

// Metadata and page reuse one anonymous read within a request, never across requests.
export const getPublicArticleForRequest = cache(getPublicArticle);
