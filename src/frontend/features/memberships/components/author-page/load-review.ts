import { listCreditArticlesAction } from "@/backend/profiles/author-page/author-page-actions";
import type { CreditArticle } from "@/shared/profiles/author-page/author-page";

export type Review = { version: string; articles: CreditArticle[] };
const MAX_PAGES = 100;

// Loads every article. If the credit changes part way through, it starts again,
// so a review never mixes an old list with a new one.
export async function loadReview(
  creditId: string,
  cancelled: () => boolean = () => false,
): Promise<Review | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const articles: CreditArticle[] = [];
    let version: string | null = null;
    let afterId: string | null = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      if (cancelled()) return null;
      const result = await listCreditArticlesAction({ creditId, afterId });
      if (!result.ok) return null;
      if (version !== null && result.version !== version) break;
      version = result.version;
      articles.push(...result.items);
      if (!result.hasMore) {
        if (articles.length !== result.total) break;
        return { version, articles };
      }
      const last = result.items.at(-1);
      if (!last) return null;
      afterId = last.id;
    }
  }
  return null;
}
