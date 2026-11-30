import { z } from "zod";
import {
  hasUnsafeEditorialText,
  isDraftUuid,
} from "@/shared/articles/draft-contract/draft-contract";
import { isValidContactEmail } from "@/shared/site-information/site-information/site-information-command";
import {
  readerMessageKindSchema,
  type ReaderMessageKind,
} from "@/shared/reader-messages/reader-message/reader-message";

export const readerSubmissionFields = [
  "kind",
  "name",
  "email",
  "subject",
  "body",
] as const;
export type ReaderSubmissionField = (typeof readerSubmissionFields)[number];
export type ReaderSubmissionValues = Record<ReaderSubmissionField, string>;
// Starts empty. People leave it alone; simple spam bots fill it in.
export const READER_TRAP_FIELD = "leave_blank";

// Sent with the retry of a message that may already have been saved.
export const READER_RETRY_FIELD = "retry";

export type ReaderSubmissionState = {
  // "unconfirmed" means the message may have been saved, so the only safe
  // retry is the same ID with the same content.
  status: "editing" | "unconfirmed" | "sent";
  requestId: string;
  values: ReaderSubmissionValues;
  errors: Partial<Record<ReaderSubmissionField, string>>;
  problem?:
    "invalid" | "trap" | "rate_limited" | "busy" | "already_used" | "failed";
};

export const emptyReaderSubmission = (
  requestId: string,
): ReaderSubmissionState => ({
  status: "editing",
  requestId,
  values: { kind: "", name: "", email: "", subject: "", body: "" },
  errors: {},
});

export function readReaderSubmission(form: FormData): {
  requestId: string;
  values: ReaderSubmissionValues;
  trapped: boolean;
  retrying: boolean;
} {
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  return {
    requestId: text("requestId"),
    values: {
      kind: text("kind"),
      name: text("name"),
      email: text("email"),
      subject: text("subject"),
      body: text("body"),
    },
    trapped: text(READER_TRAP_FIELD) !== "",
    retrying: text(READER_RETRY_FIELD) === "1",
  };
}

// The same blank characters the database refuses at either end.
const EDGE_BLANKS =
  /^[\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/gu;
const clean = (value: string) =>
  value.replace(/\r\n?/gu, "\n").replace(EDGE_BLANKS, "");

export type ReaderSubmission = Omit<ReaderSubmissionValues, "kind"> & {
  kind: ReaderMessageKind;
};

// Mirrors submit_reader_message, so readers get a message for each field. The
// database checks everything again.
export function checkReaderSubmission(
  values: ReaderSubmissionValues,
):
  | { ok: true; message: ReaderSubmission }
  | { ok: false; errors: ReaderSubmissionState["errors"] } {
  const errors: ReaderSubmissionState["errors"] = {};
  const kind = readerMessageKindSchema.safeParse(values.kind);
  if (!kind.success) errors.kind = "Choose what your message is about.";
  const text = (
    field: "name" | "subject" | "body",
    missing: string,
    max: number,
  ) => {
    const value = clean(values[field]);
    const length = Array.from(value).length;
    if (!length) errors[field] = missing;
    else if (length > max)
      errors[field] =
        `Use ${max.toLocaleString("en-US")} characters or fewer. You have ${length.toLocaleString("en-US")}.`;
    else if (
      hasUnsafeEditorialText(value) ||
      (field !== "body" && /[\t\n\u2028\u2029]/u.test(value))
    )
      errors[field] =
        "Remove hidden formatting, such as tabs or special marks. Pasting as plain text can help.";
    return value;
  };
  const name = text("name", "Enter your name.", 120);
  const email = clean(values.email);
  if (!email) errors.email = "Enter your email address.";
  else if (!isValidContactEmail(email))
    errors.email = "Enter an email address like name@example.com.";
  const subject = text("subject", "Enter a subject.", 160);
  const body = text("body", "Enter your message.", 5000);
  if (!kind.success || Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, message: { kind: kind.data, name, email, subject, body } };
}

export const isReaderRequestId = isDraftUuid;

const resultSchema = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), replayed: z.boolean() }),
  z.strictObject({
    ok: z.literal(false),
    code: z.enum([
      "invalid_input",
      "request_conflict",
      "rate_limited",
      "retryable",
    ]),
  }),
]);
// Null means the reply says nothing about whether the message was saved.
export function parseReaderSubmissionResult(input: unknown) {
  const result = resultSchema.safeParse(input);
  return result.success ? result.data : null;
}
