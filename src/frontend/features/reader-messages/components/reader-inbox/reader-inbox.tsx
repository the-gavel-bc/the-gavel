import Link from "next/link";
import type { ReaderMessagePage } from "@/backend/reader-messages/reader-inbox/reader-inbox";
import { readerMessageKindLabels } from "@/shared/reader-messages/reader-message/reader-message";
import styles from "./reader-inbox.module.css";

const date = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/New_York",
});

export function ReaderInbox({
  page,
  closed,
  continued,
}: {
  page: ReaderMessagePage;
  closed: boolean;
  /** True past the first page. */
  continued: boolean;
}) {
  const base = closed ? "/dashboard/inbox?state=closed" : "/dashboard/inbox";
  return (
    <div className={styles.inbox}>
      <nav aria-label="Filter messages" className={styles.tabs}>
        <Link
          href="/dashboard/inbox"
          prefetch={false}
          aria-current={closed ? undefined : "page"}
        >
          Open
        </Link>
        <Link
          href="/dashboard/inbox?state=closed"
          prefetch={false}
          aria-current={closed ? "page" : undefined}
        >
          Closed
        </Link>
      </nav>
      {page.items.length === 0 ? (
        <p className={styles.empty}>
          {continued
            ? "There are no older messages."
            : closed
              ? "No messages have been closed."
              : "There are no open messages."}
        </p>
      ) : (
        <ul className={styles.rows}>
          {page.items.map((item) => (
            <li key={item.id} className={styles.row}>
              <h2 dir="auto">{item.subject}</h2>
              <p className={styles.meta}>
                <span className={styles.kind}>
                  {readerMessageKindLabels[item.kind]}
                </span>
                <span>
                  From <bdi>{item.senderName}</bdi>
                </span>
                <span>
                  Received{" "}
                  <time dateTime={item.createdAt}>
                    {date.format(new Date(item.createdAt))} ET
                  </time>
                </span>
              </p>
              <Link
                className={styles.read}
                href={`/dashboard/inbox/${item.id}`}
                prefetch={false}
                aria-label={`Read: ${item.subject}`}
              >
                Read
              </Link>
            </li>
          ))}
        </ul>
      )}
      {continued && (
        <p className={styles.newest}>
          <Link href={base} prefetch={false}>
            Newest messages
          </Link>
        </p>
      )}
      {page.nextCursor && (
        <nav aria-label="Reader inbox pages">
          <Link
            href={`/dashboard/inbox?${new URLSearchParams({
              ...(closed ? { state: "closed" } : {}),
              cursor: page.nextCursor,
            })}`}
            prefetch={false}
          >
            Next page
          </Link>
        </nav>
      )}
    </div>
  );
}
