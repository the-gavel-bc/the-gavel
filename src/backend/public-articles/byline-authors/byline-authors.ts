import "server-only";
import { z } from "zod";
import { createPublicReaderClient } from "@/backend/infrastructure/supabase/public-reader/public-reader";
import type { PublicAuthor } from "@/shared/reader/author/author";
import {
  bylinePeople,
  type ReaderArticle,
} from "@/shared/reader/reader-article/reader-article";
import {
  PUBLIC_PROFILE_COLUMNS,
  publicProfileSchema,
  toPublicAuthor,
} from "../public-author-archive/public-author-archive";

/**
 * Public profiles of the people in the byline, in byline order. Only slugs the
 * article already links are read, so hidden or private pages never appear.
 * A failed read returns no one: the article stays readable without them.
 */
export async function getBylineAuthors(
  article: Pick<ReaderArticle, "owner" | "contributors">,
): Promise<PublicAuthor[]> {
  const slugs = [
    ...new Set(bylinePeople(article).flatMap((p) => (p.slug ? [p.slug] : []))),
  ].slice(0, 32);
  if (slugs.length === 0) return [];
  try {
    const { data, error } = await createPublicReaderClient()
      .from("profiles")
      .select(PUBLIC_PROFILE_COLUMNS)
      .in("slug", slugs)
      .eq("active", true);
    if (error) return [];
    const parsed = z
      .array(publicProfileSchema)
      .max(slugs.length)
      .safeParse(data);
    if (!parsed.success) return [];
    const bySlug = new Map(parsed.data.map((p) => [p.slug, toPublicAuthor(p)]));
    return slugs.flatMap((slug) => bySlug.get(slug) ?? []);
  } catch {
    return [];
  }
}
