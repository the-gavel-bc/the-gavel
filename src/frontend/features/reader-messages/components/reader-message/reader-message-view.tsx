import type { ReaderMessage } from "@/backend/reader-messages/reader-inbox/reader-inbox";
import { contactMailto } from "@/shared/reader/contact-link/contact-link";
import {
  readerMessageDeletesAt,
  readerMessageKindLabels,
} from "@/shared/reader-messages/reader-message/reader-message";
import { ReaderMessageControls } from "./reader-message-controls";
import styles from "./reader-message.module.css";

const date = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/New_York",
});

const day = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "America/New_York",
});

// Readers are strangers, so nothing they typed becomes a link, an image or
// markup. Reply is the only link, and it opens the member's own email app.
export function ReaderMessageView({
  message,
  canDelete,
}: {
  message: ReaderMessage;
  canDelete: boolean;
}) {
  const deletesAt = readerMessageDeletesAt(message.createdAt, message.closedAt);
  const reopenedDeletesAt = readerMessageDeletesAt(message.createdAt, null);
  return (
    <article className={styles.message} aria-labelledby="message-subject">
      <h1 id="message-subject" dir="auto">
        {message.subject}
      </h1>
      <div className={styles.card}>
        <dl className={styles.details}>
          <div>
            <dt>Status</dt>
            <dd>{message.closedAt ? "Closed" : "Open"}</dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>{readerMessageKindLabels[message.kind]}</dd>
          </div>
          <div>
            <dt>From</dt>
            <dd>
              <bdi>{message.senderName}</bdi>
            </dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>
              <bdi>{message.senderEmail}</bdi>
              <span className={styles.unverified}>Email not verified</span>
            </dd>
          </div>
          <div>
            <dt>Received</dt>
            <dd>
              <time dateTime={message.createdAt}>
                {date.format(new Date(message.createdAt))} ET
              </time>
            </dd>
          </div>
          {message.closedAt && (
            <div>
              <dt>Closed</dt>
              <dd>
                <time dateTime={message.closedAt}>
                  {date.format(new Date(message.closedAt))} ET
                </time>
              </dd>
            </div>
          )}
          <div>
            <dt>Deleted automatically</dt>
            <dd>
              On or soon after{" "}
              <time dateTime={deletesAt.toISOString()}>
                {day.format(deletesAt)}
              </time>
            </dd>
          </div>
        </dl>
        <h2>Message</h2>
        <p className={styles.body} dir="auto">
          {message.body}
        </p>
      </div>
      <ReaderMessageControls
        id={message.id}
        version={message.version}
        closed={message.closedAt !== null}
        canDelete={canDelete}
        subject={message.subject}
        soonerIfReopened={
          message.closedAt && reopenedDeletesAt < deletesAt
            ? {
                at: reopenedDeletesAt.getTime(),
                label: day.format(reopenedDeletesAt),
              }
            : null
        }
        replyHref={`${contactMailto(message.senderEmail)}?subject=${encodeURIComponent(`Re: ${message.subject}`)}`}
      />
    </article>
  );
}
