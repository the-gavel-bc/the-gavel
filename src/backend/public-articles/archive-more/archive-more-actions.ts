"use server";
import type { PublicArticleCard } from "@/shared/reader/article-card/article-card";
import { getPublicArchive } from "../public-archive/public-archive";
import { listPublicArticles } from "../article-list/article-list";

export type ArchiveMoreResult =
  | { ok: true; items: PublicArticleCard[]; nextCursor: string | null }
  | { ok: false };

const slug = "[a-z0-9]+(?:-[a-z0-9]+)*";
const routes = {
  section: new RegExp(`^/sections/(${slug})$`, "u"),
  category: new RegExp(`^/sections/(${slug})/categories/(${slug})$`, "u"),
  tag: new RegExp(`^/tags/(${slug})$`, "u"),
  author: new RegExp(`^/authors/(${slug})$`, "u"),
};

async function listScope(
  scope: { kind: "tag" | "author"; slug: string },
  href: string,
  cursor: string,
) {
  const list = await listPublicArticles({ scope, limit: 12, cursor });
  return list.kind === "ok" ? { ...list, archive: { href } } : null;
}

// The next page of a public archive, for the "Load more articles" button.
// Reads only what the archive page itself shows at `<href>?cursor=<cursor>`.
// Tag and author pages skip the label lookup (the page already showed it): the
// slug is format-checked by the route pattern and the list RPC returns no items
// for a slug with no public articles, so an unknown slug yields an empty page.
export async function loadMoreArchiveArticles(
  href: unknown,
  cursor: unknown,
): Promise<ArchiveMoreResult> {
  if (
    typeof href !== "string" ||
    href.length > 400 ||
    typeof cursor !== "string" ||
    cursor.length < 1 ||
    cursor.length > 1024
  )
    return { ok: false };
  try {
    let match: RegExpExecArray | null;
    const result =
      href === "/letters"
        ? await getPublicArchive("letters", "", "", cursor)
        : (match = routes.category.exec(href))
          ? await getPublicArchive("category", match[1], match[2], cursor)
          : (match = routes.section.exec(href))
            ? await getPublicArchive("section", match[1], "", cursor)
            : (match = routes.tag.exec(href))
              ? await listScope({ kind: "tag", slug: match[1] }, href, cursor)
              : (match = routes.author.exec(href))
                ? await listScope(
                    { kind: "author", slug: match[1] },
                    href,
                    cursor,
                  )
                : null;
    // A section that resolves to another canonical archive (letters) must not
    // serve pages under a second address.
    if (result?.kind !== "ok" || result.archive.href !== href)
      return { ok: false };
    return { ok: true, items: result.items, nextCursor: result.nextCursor };
  } catch {
    return { ok: false };
  }
}
