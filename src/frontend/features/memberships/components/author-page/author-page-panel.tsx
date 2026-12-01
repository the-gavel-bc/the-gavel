"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import type { MemberSummary } from "@/backend/memberships/member-directory/member-directory";
import {
  changeInvitedPageAction,
  readInvitedPageAction,
} from "@/backend/profiles/author-page/author-page-actions";
import { Button } from "@/frontend/components/ui/button/button";
import { useConfirm } from "@/frontend/components/ui/confirm-dialog/use-confirm";
import type {
  CreditSummary,
  InvitedPage,
} from "@/shared/profiles/author-page/author-page";
import { AuthorCredits } from "./author-credits";
import { CreditReview } from "./credit-review";
import { failureMessages, useSafeRequest } from "./use-safe-request";
import styles from "./author-page.module.css";
import moderation from "../admin-members/admin-members.module.css";

type Page = Extract<InvitedPage, { ok: true }>;

// Members already have a page. Invited people get one here, and it has to
// exist before any credits can be connected to it.
export function AuthorPagePanel({
  member,
}: {
  member: Pick<
    MemberSummary,
    "userId" | "invitationId" | "displayName" | "email" | "state" | "version"
  >;
}) {
  const router = useRouter();
  const createId = useId();
  const [refreshing, startRefresh] = useTransition();
  const { confirm, confirmDialog } = useConfirm();
  const invitationId = member.state === "invited" ? member.invitationId : null;
  const personId = invitationId ?? member.userId;
  const name = member.displayName ?? member.email;
  const [opened, setOpened] = useState(false);
  const [page, setPage] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [informed, setInformed] = useState(false);
  const [reuse, setReuse] = useState(false);
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  // An earlier success must not stay beside a later failure.
  const request = useSafeRequest(() => setMessage(""));
  // One step at a time: a review replaces everything else in the panel.
  const [reviewing, setReviewing] = useState<{
    credit: CreditSummary;
    connected: boolean;
  } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const summary = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!opened || !invitationId) return;
    let cancelled = false;
    readInvitedPageAction(invitationId)
      .catch(() => null)
      .then((result) => {
        if (cancelled) return;
        setPage(result?.ok ? result : null);
        setFailed(!result?.ok);
      });
    return () => {
      cancelled = true;
    };
    // A role change above this panel also changes the invitation's version.
  }, [opened, invitationId, member.version, revision]);
  // Back returns to the button that opened the review, once it is visible.
  useEffect(() => {
    if (reviewing) return;
    opener.current?.focus();
    opener.current = null;
  }, [reviewing]);
  // The control that was used may be gone, so move focus to the result.
  useEffect(() => {
    if (message) status.current?.focus();
  }, [message, revision]);

  function refresh(text: string) {
    request.clear();
    opener.current = null;
    setReviewing(null);
    setMessage(text);
    setRevision((value) => value + 1);
    startRefresh(() => router.refresh());
  }
  function refreshPage(text: string) {
    setPage(null);
    setFailed(false);
    setInformed(false);
    setReuse(false);
    refresh(text);
  }
  function reload() {
    summary.current?.focus();
    refreshPage("");
  }

  const canCreate = Boolean(page) && informed && !request.blocked;
  function create() {
    if (!page || !invitationId || !canCreate) return;
    const command = {
      kind: "create" as const,
      invitationId,
      expectedVersion: page.version,
      requestId: crypto.randomUUID(),
      personInformed: true as const,
      reuse: page.hasFormerPage && reuse,
    };
    void request.run(
      "Creating author page…",
      () => changeInvitedPageAction(command),
      () => refreshPage(`${name} now has a public author page.`),
    );
  }
  async function remove() {
    if (
      !page ||
      !invitationId ||
      request.blocked ||
      !(await confirm({
        title: `Remove ${name}’s author page?`,
        message:
          "Readers will no longer be able to open the page, and its credits will be disconnected. Names on articles stay as plain text. Their invitation does not change.",
        confirmLabel: "Remove page",
        cancelLabel: "Keep page",
        danger: true,
      }))
    )
      return;
    const command = {
      kind: "remove" as const,
      invitationId,
      expectedVersion: page.version,
      requestId: crypto.randomUUID(),
    };
    void request.run(
      "Removing author page…",
      () => changeInvitedPageAction(command),
      () => refreshPage(`${name}’s author page was removed.`),
    );
  }

  if (!personId) return null;
  const canConnect = member.state !== "inactive";
  const showCredits = !invitationId || Boolean(page?.slug);
  return (
    <details
      className={`${moderation.moderation} ${styles.panel}`}
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary ref={summary} aria-label={`Author page and credits for ${name}`}>
        Author page and credits
      </summary>
      {opened && (
        <div className={styles.content}>
          {message && (
            <p role="status" ref={status} tabIndex={-1} className={styles.done}>
              {/* Until then, the controls above still have the old version. */}
              {refreshing ? "Saved. Updating this list…" : message}
            </p>
          )}
          {/* Hidden, not removed, so a search is still there after a review. */}
          <div className={styles.overview} hidden={Boolean(reviewing)}>
            {invitationId &&
              (failed ? (
                <div role="alert">
                  <p>The author page details could not be loaded.</p>
                  <Button variant="secondary" onClick={reload}>
                    Reload author page
                  </Button>
                </div>
              ) : !page ? (
                <p role="status">Loading author page…</p>
              ) : page.slug ? (
                <div className={styles.pageBar}>
                  <span className={styles.name}>
                    <Link
                      href={`/authors/${page.slug}`}
                      prefetch={false}
                      target="_blank"
                    >
                      View author page
                      <span className={styles.visuallyHidden}>
                        {" "}
                        (opens in a new tab)
                      </span>
                    </Link>
                    <span className={styles.meta}>
                      Public, but search engines are told not to list it until
                      they sign in.
                    </span>
                  </span>
                  <Button
                    variant="danger"
                    className={styles.quiet}
                    aria-disabled={request.blocked || undefined}
                    onClick={() => void remove()}
                  >
                    Remove page
                  </Button>
                </div>
              ) : (
                <section aria-labelledby={createId}>
                  <h3 id={createId}>Create an author page</h3>
                  <p>
                    Creates a public page with {name}’s name and published work.
                    They can then be credited before they sign in.
                  </p>
                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      checked={informed}
                      disabled={request.blocked}
                      onChange={(event) => setInformed(event.target.checked)}
                    />
                    <span>
                      I told {name} that their name and published work will be
                      public.
                    </span>
                  </label>
                  {page.hasFormerPage && (
                    <label className={styles.check}>
                      <input
                        type="checkbox"
                        checked={reuse}
                        disabled={request.blocked}
                        onChange={(event) => setReuse(event.target.checked)}
                      />
                      <span>
                        Use their earlier page, with its old name and address.
                        Connect its credits again afterward.
                      </span>
                    </label>
                  )}
                  <Button
                    aria-disabled={!canCreate || undefined}
                    onClick={create}
                  >
                    Create page
                  </Button>
                </section>
              ))}
            {showCredits && (
              <AuthorCredits
                personId={personId}
                canConnect={canConnect}
                request={request}
                revision={revision}
                onReview={(credit, connected, button) => {
                  opener.current = button;
                  request.clear();
                  setMessage("");
                  setReviewing({ credit, connected });
                }}
                onChanged={refresh}
              />
            )}
          </div>
          {reviewing && (
            <CreditReview
              key={reviewing.credit.id}
              credit={reviewing.credit}
              personId={personId}
              personName={name}
              connected={reviewing.connected || !canConnect}
              request={request}
              onChanged={refresh}
              onClose={() => {
                request.clear();
                setReviewing(null);
              }}
            />
          )}
          {request.working && <p role="status">{request.working}</p>}
          {request.failure && (
            <div role="alert" className={styles.problem}>
              <p>{failureMessages[request.failure]}</p>
              {request.retry ? (
                <Button
                  aria-disabled={Boolean(request.working) || undefined}
                  onClick={() => void request.retry?.()}
                >
                  Retry the same request
                </Button>
              ) : (
                <Button variant="secondary" onClick={reload}>
                  Reload
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {confirmDialog}
    </details>
  );
}
