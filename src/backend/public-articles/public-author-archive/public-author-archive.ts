import "server-only";
import { cache } from "react";
import { z } from "zod";
import { createPublicReaderClient } from "@/backend/infrastructure/supabase/public-reader/public-reader";
import { listPublicArticles } from "../article-list/article-list";
import type { PublicAuthor } from "@/shared/reader/author/author";
import type {
  PublicArchiveContext,
  PublicArchiveResult,
} from "../public-archive/public-archive";

const slugSchema = z
  .string()
  .min(1)
  .max(180)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export const publicProfileSchema = z.strictObject({
  display_name: z.string().refine((value) => {
    const length = Array.from(value).length;
    return length > 0 && length <= 120;
  }),
  slug: slugSchema,
  biography: z
    .string()
    .refine((value) => Array.from(value).length <= 5000)
    .nullable(),
  photo_updated_at: z.string().nullable(),
});

export const PUBLIC_PROFILE_COLUMNS =
  "display_name,slug,biography,photo_updated_at";

export function toPublicAuthor(
  profile: z.infer<typeof publicProfileSchema>,
): PublicAuthor {
  return {
    displayName: profile.display_name,
    slug: profile.slug,
    biography: profile.biography,
    photoUrl: profile.photo_updated_at
      ? `/api/public/profiles/${profile.slug}/photo?v=${Date.parse(profile.photo_updated_at)}`
      : null,
  };
}

export type PublicAuthorArchiveResult =
  | Extract<PublicArchiveResult, { kind: "notFound" | "unavailable" }>
  | (Extract<PublicArchiveResult, { kind: "ok" | "invalid" }> & {
      author: PublicAuthor;
      /** False before the person's first sign-in, so search engines skip it. */
      listed: boolean;
    });

export async function getPublicAuthorArchive(
  authorSlug: string,
  cursor?: string | string[],
): Promise<PublicAuthorArchiveResult> {
  if (!slugSchema.safeParse(authorSlug).success) return { kind: "notFound" };
  try {
    // Always use the anonymous active-only policy, even for signed-in owners.
    // Membership and Auth linkage do not belong in a public profile projection.
    const client = createPublicReaderClient();
    const { data, error } = await client
      .from("profiles")
      .select(PUBLIC_PROFILE_COLUMNS)
      .eq("slug", authorSlug)
      .eq("active", true)
      .maybeSingle();
    if (error) return { kind: "unavailable" };
    if (data === null) return { kind: "notFound" };
    const profile = publicProfileSchema.safeParse(data);
    if (!profile.success || profile.data.slug !== authorSlug)
      return { kind: "unavailable" };
    // Readers still see the page if this fails, but search engines skip it.
    const listing = await client.rpc("is_author_page_listed", {
      p_slug: authorSlug,
    });
    const listed = !listing.error && listing.data === true;
    const author = toPublicAuthor(profile.data);
    const archive: PublicArchiveContext = {
      title: author.displayName,
      section: null,
      category: null,
      isLetters: false,
      href: `/authors/${author.slug}`,
    };
    if (
      cursor !== undefined &&
      (typeof cursor !== "string" || cursor.length < 1 || cursor.length > 1024)
    )
      return { kind: "invalid", archive, author, listed };
    const result = await listPublicArticles({
      scope: { kind: "author", slug: author.slug },
      limit: 12,
      ...(cursor === undefined ? {} : { cursor }),
    });
    if (result.kind !== "ok")
      return result.kind === "invalid"
        ? { kind: "invalid", archive, author, listed }
        : { kind: "unavailable" };
    return {
      kind: "ok",
      archive,
      author,
      listed,
      items: result.items,
      nextCursor: result.nextCursor,
      continuation: cursor !== undefined,
    };
  } catch {
    return { kind: "unavailable" };
  }
}

// Share only this request's profile/list snapshot between page and metadata.
export const getPublicAuthorArchiveForRequest = cache(getPublicAuthorArchive);
