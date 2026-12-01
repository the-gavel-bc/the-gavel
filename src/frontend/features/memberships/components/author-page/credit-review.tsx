"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import {
  changeAuthorCreditAction,
  listCreditArticlesAction,
} from "@/backend/profiles/author-page/author-page-actions";
import { Button } from "@/frontend/components/ui/button/button";
import type {
  CreditArticle,
  CreditSummary,
} from "@/shared/profiles/author-page/author-page";
import type { SafeRequest } from "./use-safe-request";
import styles from "./author-page.module.css";

type Review = { version: string; articles: CreditArticle[] };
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

export function CreditReview({
  credit,
  personId,
  personName,
  connected,
  request,
  onChanged,
  onClose,
}: {
  credit: CreditSummary;
  personId: string;
  personName: string;
  /** Already on this person's page, so the review is for checking only. */
  connected: boolean;
  request: SafeRequest;
  onChanged: (message: string) => void;
  onClose: () => void;
}) {
  const [review, setReview] = useState<Review | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  // A reload can remove the button that was pressed.
  useEffect(() => heading.current?.focus(), [attempt]);
  useEffect(() => {
    let cancelled = false;
    loadReview(credit.id, () => cancelled)
      .catch(() => null)
      .then((result) => {
        if (cancelled) return;
        setReview(result);
        setFailed(!result);
      });
    return () => {
      cancelled = true;
    };
  }, [credit.id, attempt]);

  function reload() {
    setReview(null);
    setFailed(false);
    setConfirmed(false);
    request.clear();
    setAttempt((value) => value + 1);
  }
  const ready = Boolean(review) && confirmed && !request.blocked;
  function connect() {
    if (!review || !ready) return;
    const command = {
      kind: "connect" as const,
      personId,
      creditId: credit.id,
      expectedVersion: review.version,
      requestId: crypto.randomUUID(),
    };
    void request.run(
      "Connecting credit…",
      () => changeAuthorCreditAction(command),
      () =>
        onChanged(`“${credit.displayName}” now links to ${personName}’s page.`),
    );
  }

  return (
    <section className={styles.review} aria-labelledby={headingId}>
      <button
        type="button"
        className={styles.quiet}
        aria-disabled={request.blocked || undefined}
        onClick={() => {
          if (!request.blocked) onClose();
        }}
      >
        <span aria-hidden="true">←</span> Back
      </button>
      <h3 id={headingId} ref={heading} tabIndex={-1}>
        {connected
          ? `Articles credited to “${credit.displayName}”`
          : `Are these ${personName}’s articles?`}
      </h3>
      {failed ? (
        <div role="alert">
          <p>The full article list could not be loaded.</p>
          <Button variant="secondary" onClick={reload}>
            Reload articles
          </Button>
        </div>
      ) : !review ? (
        <p role="status">Loading every article…</p>
      ) : (
        <>
          <p role="status" className={styles.visuallyHidden}>
            All {review.articles.length}{" "}
            {review.articles.length === 1 ? "article" : "articles"} loaded.
          </p>
          {!connected && (
            <p>
              Open and check every article credited to “{credit.displayName}”.
            </p>
          )}
          <ul className={styles.rows}>
            {review.articles.map((article) => (
              <li key={article.id}>
                <Link
                  href={`/dashboard/articles/${article.id}`}
                  prefetch={false}
                  target="_blank"
                >
                  {article.title || "Untitled article"}
                  <span className={styles.visuallyHidden}>
                    {" "}
                    (opens in a new tab)
                  </span>
                </Link>
                <span className={styles.meta}>
                  {[
                    ...article.roles,
                    ...(article.status === "published" ? [] : [article.status]),
                  ].join(" · ")}
                </span>
              </li>
            ))}
          </ul>
          {!connected && (
            <>
              <p className={styles.warning}>
                If any article is by someone else, fix its credit before
                connecting. If {personName}’s account is ever erased while this
                is connected, this name will be{" "}
                <strong>permanently erased</strong> too.
              </p>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={request.blocked}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                <span>
                  I checked every article, and they all credit {personName}.
                </span>
              </label>
            </>
          )}
        </>
      )}
      {!connected && !failed && (
        <Button aria-disabled={!ready || undefined} onClick={connect}>
          Connect credit
        </Button>
      )}
    </section>
  );
}
