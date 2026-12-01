"use client";
import { useEffect, useId, useRef, useState } from "react";
import {
  changeAuthorCreditAction,
  listAuthorCreditsAction,
} from "@/backend/profiles/author-page/author-page-actions";
import { Button } from "@/frontend/components/ui/button/button";
import { useConfirm } from "@/frontend/components/ui/confirm-dialog/use-confirm";
import type {
  CreditListQuery,
  CreditSummary,
} from "@/shared/profiles/author-page/author-page";
import type { SafeRequest } from "./use-safe-request";
import styles from "./author-page.module.css";

type View = CreditListQuery["view"];
export type OnReview = (
  credit: CreditSummary,
  connected: boolean,
  opener: HTMLElement,
) => void;
const count = (n: number) => `${n} ${n === 1 ? "article" : "articles"}`;

// One list of credits, loaded 20 at a time.
function CreditList({
  title,
  empty,
  view,
  query,
  revision,
  personId,
  request,
  onReview,
  onChanged,
}: {
  title: string;
  empty: string;
  view: View;
  query: string | null;
  /** Changes whenever a credit moves, so every list reloads. */
  revision: number;
  personId: string;
  request: SafeRequest;
  onReview: OnReview;
  onChanged: (message: string) => void;
}) {
  const { confirm, confirmDialog } = useConfirm();
  const [items, setItems] = useState<CreditSummary[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const connected = view === "connected";
  const Heading = connected ? "h3" : "h4";
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const showMore = useRef<HTMLButtonElement>(null);

  async function load(after: CreditListQuery["after"], run: number) {
    const result = await listAuthorCreditsAction({
      personId,
      view,
      query,
      after,
    }).catch(() => null);
    // A newer search or a change replaced this request.
    if (run !== generation.current) return;
    setLoading(false);
    if (!result?.ok) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setItems((current) =>
      after && current ? [...current, ...result.items] : result.items,
    );
    // The button is about to go, so keep keyboard users in this list.
    if (!result.hasMore && document.activeElement === showMore.current)
      heading.current?.focus();
    setHasMore(result.hasMore);
  }
  const key = `${personId}:${view}:${query}:${revision}:${attempt}`;
  useEffect(() => {
    const run = ++generation.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts a new load
    setItems(null);
    setFailed(false);
    setHasMore(false);
    setLoading(true);
    void load(null, run);
    return () => {
      generation.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key covers every input
  }, [key]);

  function more() {
    const last = items?.at(-1);
    if (!last || loading || request.blocked) return;
    setLoading(true);
    void load({ name: last.displayName, id: last.id }, generation.current);
  }
  async function disconnect(credit: CreditSummary) {
    if (
      request.blocked ||
      !(await confirm({
        title: `Disconnect “${credit.displayName}”?`,
        message: `This name will become plain text on ${count(credit.articleCount)}. You can review and connect it again later.`,
        confirmLabel: "Disconnect",
        cancelLabel: "Keep connected",
      }))
    )
      return;
    const command = {
      kind: "disconnect" as const,
      personId,
      creditId: credit.id,
      requestId: crypto.randomUUID(),
    };
    void request.run(
      "Disconnecting credit…",
      () => changeAuthorCreditAction(command),
      () => onChanged(`“${credit.displayName}” is disconnected.`),
    );
  }

  return (
    <section aria-labelledby={titleId}>
      <Heading id={titleId} ref={heading} tabIndex={-1}>
        {title}
      </Heading>
      {items?.length === 0 && <p className={styles.meta}>{empty}</p>}
      {items && items.length > 0 && (
        <ul className={styles.rows}>
          {items.map((credit) => {
            const label = `${credit.displayName}, ${count(credit.articleCount)}`;
            return (
              <li key={credit.id}>
                <span className={styles.name}>
                  <strong>{credit.displayName}</strong>
                  <span className={styles.meta}>
                    {count(credit.articleCount)}
                  </span>
                </span>
                <Button
                  variant="secondary"
                  className={connected ? styles.quiet : undefined}
                  aria-label={
                    connected ? `View articles for ${label}` : `Review ${label}`
                  }
                  aria-disabled={request.blocked || undefined}
                  onClick={(event) => {
                    if (!request.blocked)
                      onReview(credit, connected, event.currentTarget);
                  }}
                >
                  {connected ? "View articles" : "Review"}
                </Button>
                {connected && (
                  <Button
                    variant="secondary"
                    className={styles.quiet}
                    aria-label={`Disconnect ${label}`}
                    aria-disabled={request.blocked || undefined}
                    onClick={() => void disconnect(credit)}
                  >
                    Disconnect
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {loading && <p role="status">Loading credits…</p>}
      {failed && (
        <div role="alert">
          <p>These credits could not be loaded.</p>
          <Button
            variant="secondary"
            onClick={() => {
              heading.current?.focus();
              setAttempt((value) => value + 1);
            }}
          >
            Reload credits
          </Button>
        </div>
      )}
      {hasMore && !failed && (
        <Button
          ref={showMore}
          variant="secondary"
          aria-label={`Show more: ${title}`}
          aria-disabled={loading || request.blocked || undefined}
          onClick={more}
        >
          Show more
        </Button>
      )}
      {confirmDialog}
    </section>
  );
}

export function AuthorCredits({
  canConnect,
  ...shared
}: {
  personId: string;
  /** Inactive members can be viewed and disconnected, but not connected. */
  canConnect: boolean;
  request: SafeRequest;
  revision: number;
  onReview: OnReview;
  onChanged: (message: string) => void;
}) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState<string | null>(null);
  const id = useId();
  return (
    <>
      <CreditList
        {...shared}
        title="Connected credits"
        empty="None yet."
        view="connected"
        query={null}
      />
      {canConnect && (
        <section aria-labelledby={`${id}-title`}>
          <h3 id={`${id}-title`}>Add a credit</h3>
          <form
            role="search"
            className={styles.search}
            onSubmit={(event) => {
              event.preventDefault();
              if (!shared.request.blocked) setQuery(text.trim() || null);
            }}
          >
            <label htmlFor={`${id}-search`}>Name on the article</label>
            <input
              id={`${id}-search`}
              type="search"
              maxLength={120}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                // Clearing the box brings the suggestions back.
                if (!event.target.value) setQuery(null);
              }}
            />
            <Button
              type="submit"
              variant="secondary"
              aria-disabled={shared.request.blocked || undefined}
            >
              Search
            </Button>
          </form>
          <CreditList
            {...shared}
            title={query ? `Results for “${query}”` : "Same name"}
            empty={
              query
                ? "No other unconnected credits match."
                : "No matches. Try a nickname or another spelling."
            }
            view={query ? "search" : "suggested"}
            query={query}
          />
        </section>
      )}
    </>
  );
}
