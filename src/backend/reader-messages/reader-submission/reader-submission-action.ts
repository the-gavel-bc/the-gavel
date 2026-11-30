"use server";
import { randomUUID } from "node:crypto";
import { createServiceSupabaseClient } from "@/backend/infrastructure/supabase/service/service";
import {
  checkReaderSubmission,
  emptyReaderSubmission,
  isReaderRequestId,
  parseReaderSubmissionResult,
  readReaderSubmission,
  type ReaderSubmissionState,
} from "@/shared/reader-messages/reader-submission/reader-submission";

// A public endpoint: anyone can call it with anything, so it trusts neither the
// previous state nor the form. Nothing a reader typed is logged (ADR 0017).
export async function submitReaderMessageAction(
  _previous: ReaderSubmissionState,
  form: FormData,
): Promise<ReaderSubmissionState> {
  const {
    requestId: sentId,
    values,
    trapped,
    retrying,
  } = readReaderSubmission(form);
  const requestId = isReaderRequestId(sentId) ? sentId : randomUUID();
  const editing = (
    problem: ReaderSubmissionState["problem"],
    errors: ReaderSubmissionState["errors"] = {},
    id = requestId,
  ): ReaderSubmissionState => ({
    status: "editing",
    requestId: id,
    values,
    errors,
    problem,
  });
  // Nothing was saved this time. If an earlier try may have been, that is still
  // unknown, so the message stays locked to the same ID and content.
  const notSaved = (problem: "busy" | "failed"): ReaderSubmissionState =>
    retrying
      ? { status: "unconfirmed", requestId, values, errors: {}, problem }
      : editing(problem);
  // Previews must not send messages to a real inbox.
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production")
    return notSaved("failed");
  // Shown as an error, never as success, so a real message is not lost.
  if (trapped) return editing("trap");
  const checked = checkReaderSubmission(values);
  if (!checked.ok) return editing("invalid", checked.errors);

  let client: ReturnType<typeof createServiceSupabaseClient>;
  try {
    client = createServiceSupabaseClient();
  } catch {
    // Nothing was sent, so the reader can safely keep editing.
    console.error("Reader message not sent: the server is not configured.");
    return notSaved("failed");
  }
  const { message } = checked;
  let result: ReturnType<typeof parseReaderSubmissionResult> = null;
  try {
    const { data, error } = await client.rpc("submit_reader_message", {
      p_request_id: requestId,
      p_kind: message.kind,
      p_name: message.name,
      p_email: message.email,
      p_subject: message.subject,
      p_body: message.body,
    });
    if (!error) result = parseReaderSubmissionResult(data);
  } catch {
    // A lost reply: the message may have been saved.
  }
  if (!result) {
    console.error("Reader message not confirmed: no usable database reply.");
    return { status: "unconfirmed", requestId, values, errors: {} };
  }
  if (result.ok) return { ...emptyReaderSubmission(requestId), status: "sent" };
  switch (result.code) {
    case "rate_limited":
      return editing("rate_limited");
    case "retryable":
      return notSaved("busy");
    case "request_conflict":
      // Another message already used this ID, for example from a page the
      // browser kept. A new ID lets the reader choose to send this one too.
      return editing("already_used", {}, randomUUID());
    case "invalid_input":
      return editing("failed");
  }
}
