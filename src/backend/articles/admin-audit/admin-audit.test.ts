import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import {
  access,
  articleId,
  profileId,
  queryTestClient,
  updatedAt,
} from "../draft-queries/draft-query-test-client";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  client: vi.fn(),
  connection: vi.fn(),
}));
vi.mock("@/backend/auth/access/access", () => ({
  requireActiveMembership: mocks.guard,
}));
vi.mock("@/backend/infrastructure/supabase/server/server", () => ({
  createServerSupabaseClient: mocks.client,
}));
vi.mock("next/server", () => ({ connection: mocks.connection }));
import { auditActionSchema, listAuditEvents } from "./admin-audit";

let http: ReturnType<typeof queryTestClient>;
const row = {
  event_id: articleId,
  action: "article.archived",
  resource_id: profileId,
  created_at: updatedAt,
  actor_label: "Editor",
  article_exists: true,
};
beforeEach(() => {
  vi.clearAllMocks();
  http = queryTestClient();
  mocks.client.mockResolvedValue(http.client);
  mocks.guard.mockResolvedValue({ ...access, role: "administrator" });
});

it("returns safe summaries and a filter-bound keyset cursor", async () => {
  http.respond([row, { ...row, event_id: profileId }]);
  http.respond([{ id: profileId, title: "Budget vote" }]);
  const page = await listAuditEvents({
    action: "article.archived",
    pageSize: 1,
  });
  expect(page.items).toEqual([
    {
      id: articleId,
      action: "article.archived",
      resourceId: profileId,
      createdAt: updatedAt,
      actorLabel: "Editor",
      articleExists: true,
      articleTitle: "Budget vote",
    },
  ]);
  expect(page.nextCursor).toEqual(expect.any(String));
  const url = new URL(String(http.network.mock.calls[0][0]));
  expect(url.pathname).toContain("/rpc/list_article_audit_events");
  expect(JSON.parse(String(http.network.mock.calls[0][1]?.body))).toMatchObject(
    {
      p_action: "article.archived",
      p_limit: 2,
    },
  );
  http.respond([]);
  await listAuditEvents({
    action: "article.archived",
    cursor: page.nextCursor,
  });
  // Call 1 was the title lookup for the first page: ids only, title only.
  const titles = new URL(String(http.network.mock.calls[1][0]));
  expect(titles.pathname).toContain("/articles");
  expect(titles.searchParams.get("select")).toBe("id,title");
  expect(JSON.parse(String(http.network.mock.calls[2][1]?.body))).toMatchObject(
    {
      p_before_at: updatedAt,
      p_before_id: articleId,
    },
  );
  await expect(listAuditEvents({ cursor: page.nextCursor })).rejects.toThrow(
    "Invalid audit request.",
  );
});

it("rejects malformed or unbounded requests before access or database reads", async () => {
  for (const input of [
    { pageSize: 51 },
    { action: "article.unknown" },
    { cursor: "bad" },
    { actorId: articleId },
    { pageSize: "50" },
  ])
    await expect(listAuditEvents(input)).rejects.toThrow(
      "Invalid audit request.",
    );
  expect(mocks.guard).not.toHaveBeenCalled();
  expect(http.network).not.toHaveBeenCalled();
});

it.each(["author", "editor"])(
  "blocks an %s before the RPC and masks database failures",
  async (role) => {
    mocks.guard.mockResolvedValue({ ...access, role });
    await expect(listAuditEvents({})).rejects.toThrow(
      "Administrator access required.",
    );
    expect(http.network).not.toHaveBeenCalled();
    mocks.guard.mockResolvedValue({ ...access, role: "administrator" });
    http.respond({ message: "private SQL detail" }, 500);
    await expect(listAuditEvents({})).rejects.toThrow(
      "Unable to load article activity.",
    );
  },
);

it("rejects raw or unexpected database fields in displayed events", async () => {
  for (const action of [
    "article.owner_changed",
    "article.submitted",
    "article.returned",
    "article.image_purged",
  ]) {
    http.respond([{ ...row, action, article_exists: false }]);
    const page = await listAuditEvents({ action });
    expect(page.items[0]?.action).toBe(action);
  }
  http.respond([{ ...row, actor_label: "" }]);
  await expect(listAuditEvents({})).rejects.toThrow(
    "Unable to load article activity.",
  );
});

it("keeps the activity list when the title lookup fails", async () => {
  http.respond([row]);
  http.respond({ message: "denied" }, 500);
  const page = await listAuditEvents({ pageSize: 1 });
  expect(page.items[0]).toMatchObject({
    resourceId: profileId,
    articleTitle: null,
  });
});

it("passes a trimmed search through and binds paging to it", async () => {
  http.respond([row, { ...row, event_id: profileId }]);
  const page = await listAuditEvents({ search: "  budget vote ", pageSize: 1 });
  expect(JSON.parse(String(http.network.mock.calls[0][1]?.body))).toMatchObject(
    { p_search: "budget vote" },
  );
  http.respond([]);
  await listAuditEvents({ search: "budget vote", cursor: page.nextCursor });
  await expect(
    listAuditEvents({ search: "other", cursor: page.nextCursor }),
  ).rejects.toThrow("Invalid audit request.");
  await expect(listAuditEvents({ search: "a<b" })).rejects.toThrow(
    "Invalid audit request.",
  );
});

it("keeps the audit action schema in sync with the SQL reader", () => {
  const sql = readFileSync(
    "supabase/migrations/20261121090000_urgent_review_gaps.sql",
    "utf8",
  );
  const array = sql.match(
    /allowed_actions constant text\[\] := array\[([^\]]+)\]/,
  )?.[1];
  expect(array?.match(/article\.[a-z_]+/g)?.sort()).toEqual(
    [...auditActionSchema.options].sort(),
  );
});
