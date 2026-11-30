"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/frontend/components/ui/button/button";
import {
  IconButton,
  IconLink,
} from "@/frontend/components/ui/icon-button/icon-button";
import { PencilIcon, TrashIcon } from "@/frontend/components/ui/icons/icons";
import { useConfirm } from "@/frontend/components/ui/confirm-dialog/use-confirm";
import {
  archiveArticleAction,
  restoreArticleAction,
} from "@/backend/articles/article-lifecycle/article-lifecycle-actions";
import { deleteArticleAction } from "@/backend/articles/article-deletion/article-deletion-actions";
import {
  articleCapabilities,
  type StaffRole,
} from "@/shared/articles/article-permissions/article-permissions";
import styles from "./article-row-actions.module.css";

type Status = "draft" | "published" | "archived";
const failure = {
  conflict: "This article changed elsewhere. Reload the list.",
  request_conflict: "This request cannot be reused. Reload the list.",
  forbidden: "Your access no longer allows this change.",
  not_found:
    "This article changed, or you can no longer make this change. Reload the list.",
  media_cleanup_required:
    "This article has media history, so it cannot be permanently deleted yet.",
  cleanup_unavailable:
    "Media cleanup is unavailable. Run a cleanup check, then try again.",
  unavailable: "We could not confirm that. Reload the list and check.",
} as const;
const message = (code: string) =>
  failure[code as keyof typeof failure] ?? "That could not be done. Try again.";

// Edit, archive, restore and delete from the list itself. Archive is how an
// article leaves public view (there is no separate unpublish); permanent
// deletion is limited to archived articles and to administrators.
export function ArticleRowActions({
  article,
  admin,
  role,
}: {
  article: {
    id: string;
    title: string;
    status: Status;
    version: number;
    inReview?: boolean;
    publishedByMe?: boolean;
  };
  admin: boolean;
  /** The caller's role on their own list; decides which actions to offer. */
  role?: StaffRole;
}) {
  const caps = role
    ? articleCapabilities({
        role,
        isOwner: true,
        status: article.status,
        inReview: Boolean(article.inReview),
        publishedByMe: article.publishedByMe === true,
      })
    : null;
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();
  const [pending, setPending] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [problem, setProblem] = useState("");
  const busy = useRef(false);

  async function run(
    call: () => Promise<{ ok: boolean; code?: string }>,
    deleting = false,
  ): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setProblem("");
    let result: { ok: boolean; code?: string };
    try {
      result = await call();
    } catch {
      result = { ok: false, code: "unavailable" };
    }
    const didDelete = result.ok && deleting;
    busy.current = didDelete;
    setDeleted(didDelete);
    setPending(false);
    if (result.ok) router.refresh();
    else setProblem(message(result.code ?? "unavailable"));
  }
  const command = () => ({
    articleId: article.id,
    expectedVersion: article.version,
    requestId: crypto.randomUUID(),
  });

  async function archive() {
    if (
      !(await confirm({
        title: "Archive this article?",
        message: `“${article.title}” leaves public view. You can restore it later.`,
        confirmLabel: "Archive",
        cancelLabel: "Cancel",
        danger: true,
      }))
    )
      return;
    await run(() => archiveArticleAction(command()));
  }
  async function restore() {
    if (
      !(await confirm({
        title: "Restore this article?",
        message: `“${article.title}” goes back to Published.`,
        confirmLabel: "Restore",
        cancelLabel: "Cancel",
      }))
    )
      return;
    await run(() => restoreArticleAction(command()));
  }
  async function remove() {
    if (
      !(await confirm({
        title: "Permanently delete this article?",
        message: `“${article.title}” and its revision history will be permanently removed.`,
        confirmLabel: "Delete permanently",
        cancelLabel: "Cancel",
        danger: true,
      }))
    )
      return;
    await run(() => deleteArticleAction({ ...command(), confirm: true }), true);
  }

  return (
    <div className={styles.actions}>
      {article.status !== "archived" && (!caps || caps.edit) && (
        <IconLink
          href={`/dashboard/articles/${article.id}`}
          label={`${article.status === "draft" ? "Edit draft" : "Edit article"}: ${article.title}`}
          icon={<PencilIcon />}
        />
      )}
      {caps && !caps.edit && article.status !== "archived" && (
        <Link
          className={styles.edit}
          href={`/dashboard/articles/${article.id}`}
          prefetch={false}
          aria-label={`View article: ${article.title}`}
        >
          View
        </Link>
      )}
      {article.status === "published" && (!caps || caps.archive) && (
        <Button
          type="button"
          variant="danger"
          disabled={pending || deleted}
          onClick={() => void archive()}
          aria-label={`Archive article: ${article.title}`}
        >
          Archive
        </Button>
      )}
      {article.status === "archived" && admin && (
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={pending || deleted}
            onClick={() => void restore()}
            aria-label={`Restore article: ${article.title}`}
          >
            Restore
          </Button>
          <IconButton
            variant="danger"
            disabled={pending || deleted}
            onClick={() => void remove()}
            label={`Delete article: ${article.title}`}
            icon={<TrashIcon />}
          />
        </>
      )}
      {pending && <span role="status">Working…</span>}
      <p role="alert">{problem}</p>
      {confirmDialog}
    </div>
  );
}
