"use client";
import { useActionState, useLayoutEffect, useRef, useState } from "react";
import { submitReaderMessageAction } from "@/backend/reader-messages/reader-submission/reader-submission-action";
import { contactMailto } from "@/shared/reader/contact-link/contact-link";
import { readerMessageKindLabels } from "@/shared/reader-messages/reader-message/reader-message";
import {
  checkReaderSubmission,
  emptyReaderSubmission,
  READER_RETRY_FIELD,
  READER_TRAP_FIELD,
  readerSubmissionFields,
  readReaderSubmission,
  type ReaderSubmissionField,
  type ReaderSubmissionState,
} from "@/shared/reader-messages/reader-submission/reader-submission";
import { labels, problems } from "./reader-message-form-copy";
import { ReaderMessageNotices } from "./reader-message-notices";
import styles from "./reader-message-form.module.css";

export function ReaderMessageForm({
  requestId,
  contactEmail,
}: {
  requestId: string;
  contactEmail: string | null;
}) {
  // Without JavaScript the browser posts the form, and this holds the result.
  const [posted, formAction] = useActionState(
    submitReaderMessageAction,
    emptyReaderSubmission(requestId),
  );
  // With JavaScript the form is sent here instead. A lost connection can then
  // be handled, and React does not clear the form.
  const [sent, setSent] = useState<ReaderSubmissionState | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const result = useRef<HTMLDivElement>(null);
  const state = sent ?? posted;
  const { status, values, errors, problem } = state;
  const locked = status === "unconfirmed";

  // Before paint, so focus moves together with the new content.
  useLayoutEffect(() => {
    if (state.status !== "editing" || state.problem) result.current?.focus();
  }, [state]);

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const { requestId: id, values: typed } = readReaderSubmission(data);
    // Checked here first, so only a message that could be saved is ever sent
    // and, if the connection drops, locked. The server checks it again.
    const checked = checkReaderSubmission(typed);
    if (!checked.ok) {
      setSent({
        status: "editing",
        requestId: id,
        values: typed,
        errors: checked.errors,
        problem: "invalid",
      });
      return;
    }
    busy.current = true;
    setPending(true);
    let next: ReaderSubmissionState;
    try {
      next = await submitReaderMessageAction(state, data);
    } catch {
      // The connection failed, so the message may or may not have been saved.
      next = {
        status: "unconfirmed",
        requestId: id,
        values: typed,
        errors: {},
      };
    }
    if (next.problem === "trap") {
      const trap = form.elements.namedItem(READER_TRAP_FIELD);
      if (trap instanceof HTMLInputElement) trap.value = "";
    }
    busy.current = false;
    setPending(false);
    setSent(next);
  }

  const fallback = contactEmail && (
    <p>
      {status === "editing" ? "Can’t use this form? " : "Need help? "}
      Email us at{" "}
      <a href={contactMailto(contactEmail)} className={styles.link}>
        {contactEmail}
      </a>
      .
    </p>
  );

  if (status === "sent")
    return (
      <section aria-labelledby="message-form-title" className={styles.form}>
        <h2 id="message-form-title">Send us a message</h2>
        <div
          ref={result}
          tabIndex={-1}
          role="status"
          autoFocus
          className={styles.success}
        >
          <h3>Message sent</h3>
          <p>
            Thank you. Our editors can now read your message. If we reply, we
            will use the email address you gave us.
          </p>
        </div>
        {/* A full page load, so the next message gets its own ID. */}
        <a href="/letters/how-to-submit" className={styles.link}>
          Send another message
        </a>
      </section>
    );

  const described = (field: ReaderSubmissionField, hint?: string) => ({
    id: `message-${field}`,
    name: field,
    required: true,
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby":
      [hint, errors[field] && `message-${field}-error`]
        .filter(Boolean)
        .join(" ") || undefined,
  });
  const error = (field: ReaderSubmissionField) =>
    errors[field] && (
      <p id={`message-${field}-error`} className={styles.error}>
        {errors[field]}
      </p>
    );

  return (
    <section aria-labelledby="message-form-title" className={styles.form}>
      <h2 id="message-form-title">Send us a message</h2>
      <p>
        Send a Letter to the Editor, ask a question, share feedback or ask for a
        correction. Every field is required. Please do not use this form to send
        confidential tips.
      </p>
      <form
        action={formAction}
        onSubmit={(event) => void send(event)}
        noValidate
      >
        {locked ? (
          <div
            ref={result}
            tabIndex={-1}
            role="alert"
            autoFocus
            className={styles.problem}
          >
            <h3>We could not confirm that your message was sent</h3>
            <p>
              It may have been saved. Select <strong>Try again</strong> to send
              exactly the same message. If it was already saved, it will not be
              sent twice. If this keeps happening, wait 10 minutes before you
              try again.
            </p>
          </div>
        ) : (
          problem && (
            <div
              ref={result}
              tabIndex={-1}
              role="alert"
              autoFocus
              className={styles.problem}
            >
              <h3>There is a problem</h3>
              <p>{problems[problem]}</p>
              {problem === "invalid" && (
                <ul>
                  {readerSubmissionFields.map(
                    (field) =>
                      errors[field] && (
                        <li key={field}>
                          <a href={`#message-${field}`} className={styles.link}>
                            {labels[field]}: {errors[field]}
                          </a>
                        </li>
                      ),
                  )}
                </ul>
              )}
            </div>
          )
        )}
        <input type="hidden" name="requestId" value={state.requestId} />
        {locked ? (
          <>
            <input type="hidden" name={READER_RETRY_FIELD} value="1" />
            <dl className={styles.review}>
              {readerSubmissionFields.map((field) => (
                <div key={field}>
                  <dt>{labels[field]}</dt>
                  <dd dir="auto">
                    {field === "kind"
                      ? (Object.entries(readerMessageKindLabels).find(
                          ([kind]) => kind === values.kind,
                        )?.[1] ?? values.kind)
                      : values[field]}
                    <input type="hidden" name={field} value={values[field]} />
                  </dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <>
            <div className={styles.field}>
              <label htmlFor="message-kind">{labels.kind}</label>
              {error("kind")}
              <select {...described("kind")} defaultValue={values.kind}>
                <option value="">Choose one</option>
                {Object.entries(readerMessageKindLabels).map(
                  ([kind, label]) => (
                    <option key={kind} value={kind}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="message-name">{labels.name}</label>
              {error("name")}
              <input
                {...described("name")}
                type="text"
                autoComplete="name"
                defaultValue={values.name}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="message-email">{labels.email}</label>
              {error("email")}
              <input
                {...described("email")}
                type="email"
                autoComplete="email"
                defaultValue={values.email}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="message-subject">{labels.subject}</label>
              {error("subject")}
              <input
                {...described("subject")}
                type="text"
                defaultValue={values.subject}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="message-body">{labels.body}</label>
              <p id="message-body-hint" className={styles.hint}>
                Up to 5,000 characters, as plain text.
              </p>
              {error("body")}
              <textarea
                {...described("body", "message-body-hint")}
                rows={10}
                defaultValue={values.body}
              />
            </div>
            <div className={styles.trap} aria-hidden="true">
              <label htmlFor="message-trap">Leave this field blank</label>
              <input
                id="message-trap"
                name={READER_TRAP_FIELD}
                type="text"
                tabIndex={-1}
                autoComplete="off"
              />
            </div>
          </>
        )}
        <ReaderMessageNotices />
        {/* Not `disabled`, which would drop keyboard focus. */}
        <button type="submit" aria-disabled={pending || undefined}>
          {locked ? "Try again" : "Send message"}
        </button>
        <p role="status" className={styles.sending}>
          {pending ? "Sending your message…" : ""}
        </p>
      </form>
      {fallback}
    </section>
  );
}
