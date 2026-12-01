import "server-only";
import { connection } from "next/server";
import { z } from "zod";
import { requireActiveMembership } from "@/backend/auth/access/access";
import { createServerSupabaseClient } from "@/backend/infrastructure/supabase/server/server";
import { isDraftUuid } from "@/shared/articles/draft-cursor/draft-cursor";
import {
  staffRoleSchema,
  type StaffRole,
} from "@/shared/memberships/staff-roles/staff-roles";

export const memberStateSchema = z.enum([
  "all",
  "active",
  "inactive",
  "invited",
]);
export type MemberState = z.infer<typeof memberStateSchema>;
export const memberRoleSchema = staffRoleSchema;
export type MemberSummary = {
  /** Stable row key: the member's user id, or the listing id before sign-in. */
  key: string;
  userId: string | null;
  invitationId: string | null;
  email: string;
  displayName: string | null;
  role: StaffRole;
  state: "active" | "inactive" | "invited";
  version: number;
  eligible: boolean;
};
export type MemberPage = {
  items: MemberSummary[];
  /** The page shown. Lower than requested if the list is now shorter. */
  page: number;
  hasNext: boolean;
};
export type StaffSummary = {
  administrators: number;
  editors: number;
  authors: number;
  invited: number;
  inactive: number;
};
export type MemberFilters = {
  state: MemberState;
  role: z.infer<typeof memberRoleSchema> | null;
  search: string;
};

// list_staff returns at most 51 people and can only read forward.
const MAX_ROWS = 51;
// ponytail: reads every row up to the page shown, so page 40 takes 20 calls.
// Add an offset or count to list_staff if there are ever over 1,000 people.
const MAX_PAGE = 40;
const pageSchema = z.strictObject({
  state: memberStateSchema.default("all"),
  role: memberRoleSchema.optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
  pageSize: z.number().int().min(1).max(50).default(25),
});
export function normalizeMemberSearchParams(
  input: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of ["state", "role", "q", "page"] as const) {
    const value = input[key];
    if (typeof value === "string") result[key] = value;
    else if (Array.isArray(value))
      result[key] = value.length === 1 && value[0] ? value[0] : "__invalid__";
  }
  return result;
}
const rowSchema = z.object({
  key: z.string().min(1).max(64),
  user_id: z.custom<string>(isDraftUuid).nullable(),
  invitation_id: z.custom<string>(isDraftUuid).nullable(),
  email: z.string().max(255),
  display_name: z.string().min(1).max(120).nullable(),
  role: memberRoleSchema,
  state: z.enum(["active", "inactive", "invited"]),
  edit_version: z.number().int().positive(),
  eligible: z.boolean(),
});
async function requireAdministrator() {
  await connection();
  const access = await requireActiveMembership();
  if (access.role !== "administrator")
    throw new Error("Administrator access required.");
  return createServerSupabaseClient();
}

export async function listMembers(input: unknown): Promise<MemberPage> {
  const parsed = pageSchema.safeParse(input);
  if (!parsed.success) throw new Error("Invalid membership list request.");
  const { state, pageSize, role, q } = parsed.data;
  const client = await requireAdministrator();
  try {
    // One extra row shows whether there is a next page.
    const wanted = parsed.data.page * pageSize + 1;
    const rows: z.infer<typeof rowSchema>[] = [];
    while (rows.length < wanted) {
      const limit = Math.min(MAX_ROWS, wanted - rows.length);
      const last = rows.at(-1);
      const { data, error } = await client.rpc("list_staff", {
        p_limit: limit,
        p_state: state,
        p_role: role,
        p_search: q || undefined,
        p_after_email: last?.email.toLowerCase(),
        p_after_key: last?.key,
      });
      if (error) throw error;
      const batch = z.array(rowSchema).max(limit).parse(data);
      rows.push(...batch);
      if (batch.length < limit) break;
    }
    const page = Math.min(
      parsed.data.page,
      Math.max(1, Math.ceil(rows.length / pageSize)),
    );
    const start = (page - 1) * pageSize;
    const items = rows.slice(start, start + pageSize).map((row) => ({
      key: row.key,
      userId: row.user_id,
      invitationId: row.invitation_id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      state: row.state,
      version: row.edit_version,
      eligible: row.eligible,
    }));
    return {
      items,
      page,
      hasNext: page < MAX_PAGE && rows.length > start + pageSize,
    };
  } catch {
    throw new Error("Unable to load memberships.");
  }
}

export async function staffSummary(): Promise<StaffSummary> {
  const client = await requireAdministrator();
  const { data, error } = await client.rpc("staff_summary");
  const row = z
    .array(
      z.object({
        administrators: z.number().int(),
        editors: z.number().int(),
        authors: z.number().int(),
        invited: z.number().int(),
        inactive: z.number().int(),
      }),
    )
    .length(1)
    .safeParse(data);
  if (error || !row.success) throw new Error("Unable to load memberships.");
  return row.data[0];
}
