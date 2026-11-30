"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  deleteReaderMessageAction,
  setReaderMessageClosedAction,
} from "@/backend/reader-messages/reader-inbox/reader-inbox-actions";
import { useDraftNavigationGuard } from "@/frontend/components/dashboard/draft-navigation-guard/draft-navigation-guard";
import { Button } from "@/frontend/components/ui/button/button";
import { useConfirm } from "@/frontend/components/ui/confirm-dialog/use-confirm";
import type { ReaderMessageFailure } from "@/shared/reader-messages/reader-message/reader-message";
import styles from "./reader-message.module.css";

const messages: Record<ReaderMessageFailure["code"], string> = {
  invalid_input: "That change could not be made. Reload the message.",
  forbidden: "Your access no longer allows this change.",
  not_found: "This message is no longer available. It may have been deleted.",
  conflict:
    "Someone else changed this message. Reload to see its latest state.",
  // Both actions are safe to repeat, so the same button is the retry.
  unavailable: "We could not confirm the change. Try again.",
};

export function ReaderMessageControls({
  id,
  version,
  closed,
  canDelete,
  subject,
  soonerIfReopened,
  replyHref,
}: {
  id: string;
  version: number;
  closed: boolean;
  canDelete: boolean;
  subject: string;
  // Set when reopening would bring the automatic deletion date forward.
  soonerIfReopened: { at: number; label: string } | null;
  replyHref: string;
}) {
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();
  const [working, setWorking] = useState("");
  const [refreshing, startRefresh] = useTransition();
  const [done, setDone] = useState("");
  const [problem, setProblem] = useState<ReaderMessageFailure["code"] | null>(
    null,
  );
  const [deleted, setDeleted] = useState(false);
  const busy = useRef(false);
  const blocked = Boolean(working) || refreshing || deleted;
  useDraftNavigationGuard(Boolean(working));
  // Not `disabled`: that drops keyboard focus to the top of the page, so the
  // next key press would miss the button. The handlers ignore presses instead.
  const unavailable = { "aria-disabled": blocked || undefined };

  // Runs one change at a time; a lost reply is reported as "unavailable".
  async function run<T extends { ok: true } | ReaderMessageFailure>(
    label: string,
    call: () => Promise<T>,
  ): Promise<Extract<T, { ok: true }> | null> {
    if (busy.current) return null;
    busy.current = true;
    setWorking(label);
    setDone("");
    setProblem(null);
    let result: T | ReaderMessageFailure;
    try {
      result = await call();
    } catch {
      result = { ok: false, code: "unavailable" };
    }
    busy.current = false;
    setWorking("");
    if (result.ok) return result as Extract<T, { ok: true }>;
    setProblem(result.code);
    return null;
  }

  async function changeState() {
    if (blocked) return;
    const next = !closed;
    if (
      !next &&
      soonerIfReopened &&
      !(await confirm({
        title: "Reopen this message?",
        message:
          soonerIfReopened.at <= Date.now()
            ? "This message arrived over a year ago. If you reopen it, it could be permanently deleted at the next daily cleanup. Closing it again before then keeps it for another 90 days."
            : `Open messages are deleted one year after they arrive. If you reopen this one, it will be permanently deleted sooner: on or soon after ${soonerIfReopened.label}.`,
        confirmLabel: "Reopen message",
        cancelLabel: "Keep closed",
      }))
    )
      return;
    const result = await run(
      next ? "Closing message…" : "Reopening message…",
      () =>
        setReaderMessageClosedAction({
          id,
          expectedVersion: version,
          closed: next,
        }),
    );
    if (!result) return;
    setDone(next ? "Message closed." : "Message reopened.");
    startRefresh(() => router.refresh());
  }

  async function remove() {
    if (blocked) return;
    if (
      !(await confirm({
        title: "Permanently delete this message?",
        message: `“${subject}” and the sender’s details will be deleted. This cannot be undone.`,
        confirmLabel: "Delete permanently",
        cancelLabel: "Keep message",
        danger: true,
      }))
    )
      return;
    const result = await run("Deleting message…", () =>
      deleteReaderMessageAction({ id, expectedVersion: version }),
    );
    if (!result) return;
    setDeleted(true);
    router.replace(
      `/dashboard/inbox?${closed ? "state=closed&" : ""}deleted=1`,
    );
  }

  return (
    <section aria-label="Message actions" className={styles.controls}>
      <div className={styles.actions}>
        {/* A plain link: the address goes to the email app, not to a server. */}
        <a className={styles.reply} href={replyHref}>
          Reply by email
        </a>
        <Button
          variant="secondary"
          {...unavailable}
          onClick={() => void changeState()}
        >
          {closed ? "Reopen message" : "Close message"}
        </Button>
        {canDelete && (
          <Button
            variant="danger"
            {...unavailable}
            onClick={() => void remove()}
          >
            Delete message
          </Button>
        )}
      </div>
      {working && <p role="status">{working}</p>}
      {done && <p role="status">{done}</p>}
      {problem && (
        <div role="alert">
          <p>{messages[problem]}</p>
          {["conflict", "invalid_input", "not_found"].includes(problem) && (
            <Button
              variant="secondary"
              disabled={blocked}
              onClick={() => {
                setProblem(null);
                startRefresh(() => router.refresh());
              }}
            >
              Reload message
            </Button>
          )}
        </div>
      )}
      <noscript>Enable JavaScript to close or delete messages.</noscript>
      {confirmDialog}
    </section>
  );
}
