"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { getCurrentAccess } from "@/backend/auth/access/access";
import { createServerSupabaseClient } from "@/backend/infrastructure/supabase/server/server";
import { invalidatePublicShell } from "@/backend/public-site/public-shell-cache/public-shell-cache";
import {
  creditArticlesQuerySchema,
  creditArticlesSchema,
  creditChangeSchema,
  creditCommandSchema,
  creditListQuerySchema,
  creditListSchema,
  invitedPageChangeSchema,
  invitedPageCommandSchema,
  invitedPageSchema,
  type AuthorPageFailure,
  type CreditArticles,
  type CreditArticlesQuery,
  type CreditChange,
  type CreditCommand,
  type CreditList,
  type CreditListQuery,
  type InvitedPage,
  type InvitedPageChange,
  type InvitedPageCommand,
} from "@/shared/profiles/author-page/author-page";
import { isDraftUuid } from "@/shared/articles/draft-contract/draft-contract";

type Client = Awaited<ReturnType<typeof createServerSupabaseClient>>;
const fail = (code: AuthorPageFailure["code"]): AuthorPageFailure => ({
  ok: false,
  code,
});

// Runs one database function for an administrator. The function checks access
// again. A missing or unexpected reply leaves the result unknown.
async function asAdministrator<T>(
  schema: z.ZodType<T>,
  call: (client: Client) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T | AuthorPageFailure> {
  try {
    const access = await getCurrentAccess();
    if (access.status !== "active" || access.role !== "administrator")
      return fail("forbidden");
    const { data, error } = await call(await createServerSupabaseClient());
    const result = schema.safeParse(data);
    return !error && result.success ? result.data : fail("unavailable");
  } catch {
    return fail("unavailable");
  }
}

// Some public content is cached briefly, so refresh that too.
function refresh() {
  invalidatePublicShell();
  try {
    revalidatePath("/dashboard/admin/members");
  } catch {
    console.error("Author page change saved; member list refresh failed.");
  }
}

export async function readInvitedPageAction(
  invitationId: string,
): Promise<InvitedPage> {
  if (!isDraftUuid(invitationId)) return fail("invalid_input");
  return asAdministrator(invitedPageSchema, (client) =>
    client.rpc("get_invited_author_page", { p_invitation_id: invitationId }),
  );
}

export async function changeInvitedPageAction(
  command: InvitedPageCommand,
): Promise<InvitedPageChange> {
  const parsed = invitedPageCommandSchema.safeParse(command);
  if (!parsed.success) return fail("invalid_input");
  const value = parsed.data;
  const target = {
    p_invitation_id: value.invitationId,
    p_expected_version: value.expectedVersion,
    p_request_id: value.requestId,
  };
  const result = await asAdministrator(invitedPageChangeSchema, (client) =>
    value.kind === "create"
      ? client.rpc("create_invited_author_page", {
          ...target,
          p_person_informed: value.personInformed,
          p_reuse: value.reuse,
        })
      : client.rpc("remove_invited_author_page", target),
  );
  // A reply for the other change says nothing about this one.
  if (result.ok && (result.slug !== null) !== (value.kind === "create"))
    return fail("unavailable");
  if (result.ok) refresh();
  return result;
}

export async function listAuthorCreditsAction(
  query: CreditListQuery,
): Promise<CreditList> {
  const parsed = creditListQuerySchema.safeParse(query);
  if (!parsed.success) return fail("invalid_input");
  const { personId, view, query: search, after } = parsed.data;
  return asAdministrator(creditListSchema, (client) =>
    client.rpc("list_author_credits", {
      p_user_id: personId,
      p_view: view,
      ...(search === null ? {} : { p_query: search }),
      ...(after ? { p_after_name: after.name, p_after_id: after.id } : {}),
    }),
  );
}

export async function listCreditArticlesAction(
  query: CreditArticlesQuery,
): Promise<CreditArticles> {
  const parsed = creditArticlesQuerySchema.safeParse(query);
  if (!parsed.success) return fail("invalid_input");
  const { creditId, afterId } = parsed.data;
  return asAdministrator(creditArticlesSchema, (client) =>
    client.rpc("list_credit_articles", {
      p_credit_id: creditId,
      ...(afterId ? { p_after_id: afterId } : {}),
    }),
  );
}

export async function changeAuthorCreditAction(
  command: CreditCommand,
): Promise<CreditChange> {
  const parsed = creditCommandSchema.safeParse(command);
  if (!parsed.success) return fail("invalid_input");
  const value = parsed.data;
  const target = {
    p_user_id: value.personId,
    p_credit_id: value.creditId,
    p_request_id: value.requestId,
  };
  const result = await asAdministrator(creditChangeSchema, (client) =>
    value.kind === "connect"
      ? client.rpc("connect_author_credit", {
          ...target,
          p_expected_version: value.expectedVersion,
        })
      : client.rpc("disconnect_author_credit", target),
  );
  if (result.ok && result.connected !== (value.kind === "connect"))
    return fail("unavailable");
  if (result.ok) refresh();
  return result;
}
