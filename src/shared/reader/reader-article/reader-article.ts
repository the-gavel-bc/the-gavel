import type { DraftDocument } from "@/shared/articles/draft-contract/draft-contract";

type Person = { displayName: string; slug: string | null };
type Taxonomy = { id: string; name: string; slug: string };
export type ReaderImage = { id: string; width: number; height: number };

export type ReaderArticle = {
  id: string;
  title: string;
  excerpt: string | null;
  publishedAt: string;
  content: DraftDocument | null;
  section: Taxonomy;
  owner: Person & { biography: string | null; photoUrl?: string | null };
  categories: Taxonomy[];
  tags: Taxonomy[];
  contributors: (Person & {
    role: "writer" | "editor" | "creative";
    displayOrder: number;
  })[];
  mainImage:
    | (ReaderImage & { alt: string; credit: string; caption: string | null })
    | null;
  bodyImages: ReaderImage[];
  /** Plain-text note editors add after publication or review. */
  correction?: string | null;
  /** When the correction was added or last changed; drives "Updated". */
  correctedAt?: string | null;
};

type Credited = {
  owner: Person;
  contributors: (Person & { role: string; displayOrder: number })[];
};

/**
 * The byline: credited writers in order, or the owner when none are credited.
 * The header, the end-of-article biographies and share metadata all use it.
 */
export function bylinePeople<T extends Credited>(
  article: T,
): (T["owner"] | T["contributors"][number])[] {
  const writers = article.contributors
    .filter((person) => person.role === "writer")
    .sort((a, b) => a.displayOrder - b.displayOrder);
  return writers.length ? writers : [article.owner];
}

export type ArticleImageUrl = (articleId: string, assetId: string) => string;

export const publicArticleImageUrl: ArticleImageUrl = (articleId, assetId) =>
  `/api/public/articles/${articleId.toLowerCase()}/media/${assetId.toLowerCase()}`;
