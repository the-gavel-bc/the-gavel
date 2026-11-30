import { z } from "zod";
import { isDraftUuid } from "@/shared/articles/draft-contract/draft-contract";

export const readerMessageKindSchema = z.enum([
  "letter",
  "question",
  "correction",
]);
export type ReaderMessageKind = z.infer<typeof readerMessageKindSchema>;
export const readerMessageKindLabels: Record<ReaderMessageKind, string> = {
  letter: "Letter to the Editor",
  question: "Question or feedback",
  correction: "Correction request",
};

const day = 24 * 60 * 60 * 1000;
// When the daily cleanup may delete a message. The database decides
// (delete_expired_reader_messages); these must match its 90 and 365 days.
export function readerMessageDeletesAt(
  createdAt: string,
  closedAt: string | null,
): Date {
  return closedAt
    ? new Date(Date.parse(closedAt) + 90 * day)
    : new Date(Date.parse(createdAt) + 365 * day);
}

const version = z.number().int().min(1).max(2147483647);
const target = {
  id: z.custom<string>(isDraftUuid),
  expectedVersion: version,
};
export const readerMessageStateCommandSchema = z.strictObject({
  ...target,
  closed: z.boolean(),
});
export type ReaderMessageStateCommand = z.infer<
  typeof readerMessageStateCommandSchema
>;
export const readerMessageDeletionCommandSchema = z.strictObject(target);
export type ReaderMessageDeletionCommand = z.infer<
  typeof readerMessageDeletionCommandSchema
>;

const failure = z.strictObject({
  ok: z.literal(false),
  code: z.enum([
    "invalid_input",
    "forbidden",
    "not_found",
    "conflict",
    "unavailable",
  ]),
});
export type ReaderMessageFailure = z.infer<typeof failure>;
const stateResult = z.discriminatedUnion("ok", [
  z.strictObject({
    ok: z.literal(true),
    version,
    closed: z.boolean(),
    changed: z.boolean(),
  }),
  failure,
]);
export type ReaderMessageStateResult = z.infer<typeof stateResult>;
const deletionResult = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true) }),
  failure,
]);
export type ReaderMessageDeletionResult = z.infer<typeof deletionResult>;

// An unexpected reply leaves the outcome unknown, so it is "unavailable".
export function parseReaderMessageStateResult(
  input: unknown,
  closed: boolean,
): ReaderMessageStateResult {
  const result = stateResult.safeParse(input);
  return result.success && (!result.data.ok || result.data.closed === closed)
    ? result.data
    : { ok: false, code: "unavailable" };
}
export function parseReaderMessageDeletionResult(
  input: unknown,
): ReaderMessageDeletionResult {
  const result = deletionResult.safeParse(input);
  return result.success ? result.data : { ok: false, code: "unavailable" };
}
