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
import { CreditItem } from "./credit-item";
import type { SafeRequest } from "./use-safe-request";
import styles from "./author-page.module.css";

type Shared = {
  personId: string;
  personName: string;
  request: SafeRequest;
  /** Changes whenever a credit moves, so both lists reload. */
  revision: number;
  onChanged: (message: string) => void;
};

// One list of credits with their articles, loaded 20 credits at a time.
function CreditList({
  title,
  hint,
  empty,
  view,
  personId,
  personName,
  request,
  revision,
  onChanged,
}: Shared & {
  title: string;
  hint?: string;
  empty: string;
  view: CreditListQuery["view"];
}) {
  const { confirm, confirmDialog } = useConfirm();
  const [items, setItems] = useState<CreditSummary[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const connected = view === "connected";
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const showMore = useRef<HTMLButtonElement>(null);

  async function load(after: CreditListQuery["after"], run: number) {
    const result = await listAuthorCreditsAction({
      personId,
      view,
      after,
    }).catch(() => null);
    // A newer load replaced this one.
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
  const key = `${personId}:${view}:${revision}:${attempt}`;
  useEffect(() => {
    const run = ++generation.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts a new load
    setItems(null);
    setConfirming(null);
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
    const articles = `${credit.articleCount} ${credit.articleCount === 1 ? "article" : "articles"}`;
    if (
      request.blocked ||
      !(await confirm({
        title: `Disconnect “${credit.displayName}”?`,
        message: `This name will become plain text on ${articles}. You can connect it again later.`,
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

  // A credit that is no longer used has nothing to check, so it cannot be
  // connected. It can still be disconnected.
  const shown = items?.filter((credit) => connected || credit.articleCount > 0);
  return (
    <section aria-labelledby={titleId}>
      <h3 id={titleId} ref={heading} tabIndex={-1}>
        {title}
      </h3>
      {shown?.length === 0 && !hasMore && (
        <p className={styles.meta}>{empty}</p>
      )}
      {shown && shown.length > 0 && (
        <>
          {hint && <p className={styles.meta}>{hint}</p>}
          <ul className={styles.credits}>
            {shown.map((credit) => (
              <CreditItem
                key={credit.id}
                credit={credit}
                personId={personId}
                personName={personName}
                connected={connected}
                confirming={confirming === credit.id}
                onConfirming={(open) => setConfirming(open ? credit.id : null)}
                request={request}
                onChanged={onChanged}
                onDisconnect={() => void disconnect(credit)}
              />
            ))}
          </ul>
        </>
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
}: Shared & {
  /** Inactive members' credits can be disconnected, but not connected. */
  canConnect: boolean;
}) {
  return (
    <>
      {canConnect && (
        <>
          <CreditList
            {...shared}
            title="One-off credits"
            hint="These articles use the same name, but do not link to their page. People can share a name, so check each one."
            empty="No unlinked articles credit exactly this name."
            view="suggested"
          />
          <p className={styles.meta}>
            Missing an article? It may use another spelling. Open it, remove the
            old name and add {shared.personName} as the contributor.
          </p>
        </>
      )}
      <CreditList
        {...shared}
        title="Linked one-off credits"
        empty="None yet."
        view="connected"
      />
    </>
  );
}
