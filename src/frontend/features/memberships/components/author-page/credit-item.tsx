"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { changeAuthorCreditAction } from "@/backend/profiles/author-page/author-page-actions";
import { Button } from "@/frontend/components/ui/button/button";
import type { CreditSummary } from "@/shared/profiles/author-page/author-page";
import { loadReview, type Review } from "./load-review";
import type { SafeRequest } from "./use-safe-request";
import styles from "./author-page.module.css";

// One credit and every article that uses it. They can only be connected together.
export function CreditItem({
  credit,
  personId,
  personName,
  connected,
  confirming,
  onConfirming,
  request,
  onChanged,
  onDisconnect,
}: {
  credit: CreditSummary;
  personId: string;
  personName: string;
  connected: boolean;
  /** Only one credit at a time shows its confirmation. */
  confirming: boolean;
  onConfirming: (open: boolean) => void;
  request: SafeRequest;
  onChanged: (message: string) => void;
  onDisconnect: () => void;
}) {
  const [review, setReview] = useState<Review | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const item = useRef<HTMLLIElement>(null);
  const connectButton = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);
  useEffect(() => {
    let stopped = false;
    loadReview(credit.id, () => stopped)
      .catch(() => null)
      .then((result) => {
        if (stopped) return;
        setReview(result);
        setFailed(!result);
      });
    return () => {
      stopped = true;
    };
  }, [credit.id, attempt]);
  // Cancel goes back to the button that opened the confirmation.
  useEffect(() => {
    if (confirming || !cancelled.current) return;
    cancelled.current = false;
    connectButton.current?.focus();
  }, [confirming]);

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

  const articles = review?.articles ?? [];
  // Credits can share a name, so button labels also name an article.
  const about =
    (articles[0]?.title || credit.displayName) +
    (articles.length > 1 ? ` and ${articles.length - 1} more` : "");
  return (
    <li ref={item} tabIndex={-1} className={styles.credit}>
      <div className={styles.creditArticles}>
        {connected && (
          <p className={styles.meta}>Credited as “{credit.displayName}”</p>
        )}
        {failed ? (
          <div role="alert">
            <p>The full article list could not be loaded.</p>
            <Button
              variant="secondary"
              onClick={() => {
                item.current?.focus();
                setFailed(false);
                setAttempt((value) => value + 1);
              }}
            >
              Reload articles
            </Button>
          </div>
        ) : !review ? (
          <p className={styles.meta}>Loading articles…</p>
        ) : (
          <ul className={styles.articles}>
            {articles.map((article) => (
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
                </Link>{" "}
                <span className={styles.roles}>
                  {[
                    ...article.roles,
                    ...(article.status === "published" ? [] : [article.status]),
                  ].join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        )}
        {!connected && articles.length > 1 && (
          <p className={styles.meta}>
            These {articles.length} articles share one credit, so they connect
            together.
          </p>
        )}
      </div>
      {connected ? (
        <Button
          variant="secondary"
          className={styles.quiet}
          aria-label={`Disconnect ${credit.displayName}: ${about}`}
          aria-disabled={request.blocked || undefined}
          onClick={onDisconnect}
        >
          Disconnect
        </Button>
      ) : (
        review &&
        !confirming && (
          <Button
            ref={connectButton}
            variant="secondary"
            aria-label={`Connect ${about}`}
            aria-disabled={request.blocked || undefined}
            onClick={() => {
              if (request.blocked) return;
              request.clear();
              setConfirmed(false);
              onConfirming(true);
            }}
          >
            Connect
          </Button>
        )
      )}
      {!connected && review && confirming && (
        <div className={styles.confirm}>
          <p className={styles.warning}>
            If any article is by someone else, fix its credit before connecting.
            If {personName}’s account is ever erased while this is connected,
            this name will be <strong>permanently erased</strong> too.
          </p>
          <label className={styles.check}>
            <input
              type="checkbox"
              // Opened by a button that has just gone away.
              autoFocus
              checked={confirmed}
              disabled={request.blocked}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            <span>
              {articles.length > 1
                ? `I checked all ${articles.length} articles, and they all credit ${personName}.`
                : `I checked this article, and it credits ${personName}.`}
            </span>
          </label>
          <div className={styles.actions}>
            <Button aria-disabled={!ready || undefined} onClick={connect}>
              Connect credit
            </Button>
            <Button
              variant="secondary"
              className={styles.quiet}
              aria-disabled={request.blocked || undefined}
              onClick={() => {
                if (request.blocked) return;
                cancelled.current = true;
                request.clear();
                onConfirming(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
