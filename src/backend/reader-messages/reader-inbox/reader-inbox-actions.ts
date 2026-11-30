"use server";
import { revalidatePath } from "next/cache";
import { getCurrentAccess } from "@/backend/auth/access/access";
import { createServerSupabaseClient } from "@/backend/infrastructure/supabase/server/server";
import {
  parseReaderMessageDeletionResult,
  parseReaderMessageStateResult,
  readerMessageDeletionCommandSchema,
  readerMessageStateCommandSchema,
  type ReaderMessageDeletionCommand,
  type ReaderMessageDeletionResult,
  type ReaderMessageStateCommand,
  type ReaderMessageStateResult,
} from "@/shared/reader-messages/reader-message/reader-message";

// The change is already saved, so a failed refresh must not report a failure.
function refreshInbox() {
  try {
    // The layout too: its navigation shows the number of open messages.
    revalidatePath("/dashboard", "layout");
  } catch {
    console.error("Reader message changed; dashboard refresh failed.");
  }
}

export async function setReaderMessageClosedAction(
  command: ReaderMessageStateCommand,
): Promise<ReaderMessageStateResult> {
  const parsed = readerMessageStateCommandSchema.safeParse(command);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  try {
    const access = await getCurrentAccess();
    if (access.status !== "active" || access.role === "author")
      return { ok: false, code: "forbidden" };
    const client = await createServerSupabaseClient();
    const { data, error } = await client.rpc("set_reader_message_closed", {
      p_id: parsed.data.id,
      p_expected_version: parsed.data.expectedVersion,
      p_closed: parsed.data.closed,
    });
    if (error) return { ok: false, code: "unavailable" };
    const result = parseReaderMessageStateResult(data, parsed.data.closed);
    if (result.ok) refreshInbox();
    return result;
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export async function deleteReaderMessageAction(
  command: ReaderMessageDeletionCommand,
): Promise<ReaderMessageDeletionResult> {
  const parsed = readerMessageDeletionCommandSchema.safeParse(command);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  try {
    const access = await getCurrentAccess();
    if (access.status !== "active" || access.role !== "administrator")
      return { ok: false, code: "forbidden" };
    const client = await createServerSupabaseClient();
    const { data, error } = await client.rpc("delete_reader_message", {
      p_id: parsed.data.id,
      p_expected_version: parsed.data.expectedVersion,
    });
    if (error) return { ok: false, code: "unavailable" };
    const result = parseReaderMessageDeletionResult(data);
    if (result.ok) refreshInbox();
    return result;
  } catch {
    return { ok: false, code: "unavailable" };
  }
}
