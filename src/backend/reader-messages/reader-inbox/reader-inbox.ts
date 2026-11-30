import "server-only";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  getCurrentAccess,
  requireActiveMembership,
} from "@/backend/auth/access/access";
import { createServerSupabaseClient } from "@/backend/infrastructure/supabase/server/server";
import {
  isDatabaseTimestamp,
  isDraftUuid,
} from "@/shared/articles/draft-cursor/draft-cursor";
import { decodeCursorEnvelope } from "@/shared/pagination/cursor-envelope/cursor-envelope";
import {
  readerMessageKindSchema,
  type ReaderMessageKind,
} from "@/shared/reader-messages/reader-message/reader-message";

const pageSize = 20;
const uuid = z.custom<string>(isDraftUuid);
const timestamp = z.custom<string>(isDatabaseTimestamp);
// Strict, so an unexpected field such as an email in a list fails the read.
const summaryRow = z.strictObject({
  id: uuid,
  kind: readerMessageKindSchema,
  sender_name: z.string().min(1),
  subject: z.string().min(1),
  created_at: timestamp,
  closed_at: timestamp.nullable(),
});
const messageRow = summaryRow.extend({
  sender_email: z.string().min(1),
  body: z.string().min(1),
  edit_version: z.number().int().positive(),
});

export type ReaderMessageSummary = {
  id: string;
  kind: ReaderMessageKind;
  senderName: string;
  subject: string;
  createdAt: string;
  closedAt: string | null;
};
export type ReaderMessage = ReaderMessageSummary & {
  senderEmail: string;
  body: string;
  version: number;
};
export type ReaderMessagePage = {
  items: ReaderMessageSummary[];
  nextCursor: string | null;
};

const summary = (row: z.infer<typeof summaryRow>): ReaderMessageSummary => ({
  id: row.id,
  kind: row.kind,
  senderName: row.sender_name,
  subject: row.subject,
  createdAt: row.created_at,
  closedAt: row.closed_at,
});

// A cursor only continues the list, open or closed, that it came from.
function decodeCursor(value: unknown, closed: boolean) {
  const cursor = decodeCursorEnvelope(value, 512);
  return cursor &&
    Object.keys(cursor).length === 4 &&
    cursor.version === 1 &&
    cursor.closed === closed &&
    isDraftUuid(cursor.id) &&
    isDatabaseTimestamp(cursor.createdAt)
    ? { id: cursor.id, createdAt: cursor.createdAt }
    : null;
}

// The database functions refuse everyone else too; this avoids the call.
async function requireInboxAccess() {
  await connection();
  const access = await requireActiveMembership();
  if (access.role === "author") redirect("/dashboard");
  return access;
}

export async function listReaderMessages(input: {
  closed: boolean;
  cursor?: string | string[];
}): Promise<ReaderMessagePage> {
  await requireInboxAccess();
  const cursor =
    input.cursor === undefined
      ? undefined
      : decodeCursor(input.cursor, input.closed);
  if (cursor === null) throw new Error("Invalid reader inbox request.");
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("list_reader_messages", {
    p_closed: input.closed,
    p_limit: pageSize + 1,
    p_before_at: cursor?.createdAt,
    p_before_id: cursor?.id,
  });
  const rows = z
    .array(summaryRow)
    .max(pageSize + 1)
    .safeParse(data);
  if (error || !rows.success)
    throw new Error("Unable to load the reader inbox.");
  const items = rows.data.slice(0, pageSize).map(summary);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.data.length > pageSize && last
        ? Buffer.from(
            JSON.stringify({
              version: 1,
              closed: input.closed,
              id: last.id,
              createdAt: last.createdAt,
            }),
          ).toString("base64url")
        : null,
  };
}

/** One full message and whether the caller may delete it, or null if missing. */
export async function getReaderMessage(
  id: string,
): Promise<{ message: ReaderMessage; canDelete: boolean } | null> {
  const access = await requireInboxAccess();
  if (!isDraftUuid(id)) return null;
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("get_reader_message", { p_id: id });
  const rows = z.array(messageRow).max(1).safeParse(data);
  if (error || !rows.success || (rows.data[0] && rows.data[0].id !== id))
    throw new Error("Unable to load this message.");
  const row = rows.data[0];
  return row
    ? {
        message: {
          ...summary(row),
          senderEmail: row.sender_email,
          body: row.body,
          version: row.edit_version,
        },
        canDelete: access.role === "administrator",
      }
    : null;
}

/** For the navigation only: null when unknown, so a failure breaks no page. */
export async function countOpenReaderMessages(): Promise<number | null> {
  try {
    const access = await getCurrentAccess();
    if (access.status !== "active" || access.role === "author") return null;
    const client = await createServerSupabaseClient();
    const { data, error } = await client.rpc("count_open_reader_messages");
    const count = z.number().int().nonnegative().safeParse(data);
    return error || !count.success ? null : count.data;
  } catch {
    return null;
  }
}
