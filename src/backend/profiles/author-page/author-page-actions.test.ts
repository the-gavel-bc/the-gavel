import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  client: vi.fn(),
  rpc: vi.fn(),
  invalidate: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/backend/auth/access/access", () => ({
  getCurrentAccess: mocks.access,
}));
vi.mock("@/backend/infrastructure/supabase/server/server", () => ({
  createServerSupabaseClient: mocks.client,
}));
vi.mock("@/backend/public-site/public-shell-cache/public-shell-cache", () => ({
  invalidatePublicShell: mocks.invalidate,
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

import type {
  CreditCommand,
  CreditListQuery,
  InvitedPageCommand,
} from "@/shared/profiles/author-page/author-page";
import {
  changeAuthorCreditAction,
  changeInvitedPageAction,
  listAuthorCreditsAction,
  listCreditArticlesAction,
  readInvitedPageAction,
} from "./author-page-actions";

const id = (n: number) => `a0000000-0000-4000-8000-00000000000${n}`;
const review = "ab".repeat(32);
const create: InvitedPageCommand = {
  kind: "create",
  invitationId: id(1),
  expectedVersion: 2,
  requestId: id(2),
  personInformed: true,
  reuse: false,
};
const remove: InvitedPageCommand = {
  kind: "remove",
  invitationId: id(1),
  expectedVersion: 3,
  requestId: id(3),
};
const connect: CreditCommand = {
  kind: "connect",
  personId: id(1),
  creditId: id(4),
  requestId: id(5),
  expectedVersion: review,
};
const disconnect: CreditCommand = {
  kind: "disconnect",
  personId: id(1),
  creditId: id(4),
  requestId: id(6),
};
const search: CreditListQuery = {
  personId: id(1),
  view: "search",
  query: " Jane ",
  after: { name: "Jane", id: id(4) },
};
const reply = (data: unknown) =>
  mocks.rpc.mockResolvedValueOnce({ data, error: null });
const pageReply = (slug: string | null) => ({
  ok: true,
  version: 3,
  changed: true,
  replayed: false,
  slug,
});
const creditReply = (connected: boolean) => ({
  ok: true,
  connected,
  changed: true,
  replayed: false,
});
const every = () => [
  readInvitedPageAction(id(1)),
  changeInvitedPageAction(create),
  listAuthorCreditsAction(search),
  listCreditArticlesAction({ creditId: id(4), afterId: null }),
  changeAuthorCreditAction(connect),
];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ status: "active", role: "administrator" });
  mocks.client.mockResolvedValue({ rpc: mocks.rpc });
});

it.each([
  { status: "active", role: "author" },
  { status: "active", role: "editor" },
  { status: "pending" },
  { status: "signedOut" },
])("refuses %j before reaching the database", async (access) => {
  mocks.access.mockResolvedValue(access);
  for (const result of await Promise.all(every()))
    expect(result).toEqual({ ok: false, code: "forbidden" });
  expect(mocks.client).not.toHaveBeenCalled();
});

it("refuses bad input before checking access", async () => {
  const results = await Promise.all([
    readInvitedPageAction("bad"),
    changeInvitedPageAction({
      ...create,
      personInformed: false,
    } as unknown as InvitedPageCommand),
    changeInvitedPageAction({ ...remove, reuse: true } as InvitedPageCommand),
    listAuthorCreditsAction({ ...search, query: null }),
    listAuthorCreditsAction({ ...search, view: "suggested" }),
    listAuthorCreditsAction({ ...search, query: "  " }),
    listCreditArticlesAction({ creditId: "bad", afterId: null }),
    changeAuthorCreditAction({ ...connect, expectedVersion: "old" }),
    changeAuthorCreditAction({
      ...disconnect,
      expectedVersion: review,
    } as unknown as CreditCommand),
  ]);
  for (const result of results)
    expect(result).toEqual({ ok: false, code: "invalid_input" });
  expect(mocks.access).not.toHaveBeenCalled();
});

it("sends exact page changes, then refreshes", async () => {
  reply(pageReply("jane-doe-2"));
  expect(await changeInvitedPageAction(create)).toEqual(
    pageReply("jane-doe-2"),
  );
  expect(mocks.rpc).toHaveBeenLastCalledWith("create_invited_author_page", {
    p_invitation_id: id(1),
    p_expected_version: 2,
    p_request_id: id(2),
    p_person_informed: true,
    p_reuse: false,
  });
  reply(pageReply(null));
  expect(await changeInvitedPageAction(remove)).toEqual(pageReply(null));
  expect(mocks.rpc).toHaveBeenLastCalledWith("remove_invited_author_page", {
    p_invitation_id: id(1),
    p_expected_version: 3,
    p_request_id: id(3),
  });
  expect(mocks.invalidate).toHaveBeenCalledTimes(2);
  expect(mocks.revalidate).toHaveBeenCalledWith("/dashboard/admin/members");
});

it("sends exact credit changes, then refreshes", async () => {
  reply(creditReply(true));
  expect(await changeAuthorCreditAction(connect)).toEqual(creditReply(true));
  expect(mocks.rpc).toHaveBeenLastCalledWith("connect_author_credit", {
    p_user_id: id(1),
    p_credit_id: id(4),
    p_request_id: id(5),
    p_expected_version: review,
  });
  reply(creditReply(false));
  expect(await changeAuthorCreditAction(disconnect)).toEqual(
    creditReply(false),
  );
  expect(mocks.rpc).toHaveBeenLastCalledWith("disconnect_author_credit", {
    p_user_id: id(1),
    p_credit_id: id(4),
    p_request_id: id(6),
  });
  expect(mocks.invalidate).toHaveBeenCalledTimes(2);
});

it("reads pages, credits and articles with only the needed filters", async () => {
  const page = {
    ok: true,
    version: 1,
    displayName: null,
    slug: null,
    hasFormerPage: true,
  };
  reply(page);
  expect(await readInvitedPageAction(id(1))).toEqual(page);
  const credits = {
    ok: true,
    hasMore: true,
    items: [{ id: id(4), displayName: "Jane", articleCount: 2 }],
  };
  reply(credits);
  expect(await listAuthorCreditsAction(search)).toEqual(credits);
  expect(mocks.rpc).toHaveBeenLastCalledWith("list_author_credits", {
    p_user_id: id(1),
    p_view: "search",
    p_query: "Jane",
    p_after_name: "Jane",
    p_after_id: id(4),
  });
  reply(credits);
  await listAuthorCreditsAction({
    personId: id(1),
    view: "connected",
    query: null,
    after: null,
  });
  expect(mocks.rpc).toHaveBeenLastCalledWith("list_author_credits", {
    p_user_id: id(1),
    p_view: "connected",
  });
  const articles = {
    ok: true,
    displayName: "Jane",
    version: review,
    total: 1,
    hasMore: false,
    items: [{ id: id(7), title: "Story", status: "draft", roles: ["writer"] }],
  };
  reply(articles);
  expect(
    await listCreditArticlesAction({ creditId: id(4), afterId: id(6) }),
  ).toEqual(articles);
  expect(mocks.rpc).toHaveBeenLastCalledWith("list_credit_articles", {
    p_credit_id: id(4),
    p_after_id: id(6),
  });
  expect(mocks.invalidate).not.toHaveBeenCalled();
});

it("treats every unexpected reply as unknown, and refreshes nothing", async () => {
  const unknown = { ok: false, code: "unavailable" };
  for (const outcome of [
    { data: { ok: true, private: "x" }, error: null },
    { data: { ok: false, code: "new_code" }, error: null },
    { data: null, error: null },
    { data: null, error: { message: "private" } },
  ]) {
    mocks.rpc.mockResolvedValue(outcome);
    for (const result of await Promise.all(every()))
      expect(result).toEqual(unknown);
  }
  mocks.rpc.mockRejectedValue(new Error("private"));
  for (const result of await Promise.all(every()))
    expect(result).toEqual(unknown);
  // A reply for the opposite change.
  mocks.rpc.mockReset();
  reply(pageReply(null));
  expect(await changeInvitedPageAction(create)).toEqual(unknown);
  reply(pageReply("jane"));
  expect(await changeInvitedPageAction(remove)).toEqual(unknown);
  reply(creditReply(false));
  expect(await changeAuthorCreditAction(connect)).toEqual(unknown);
  expect(mocks.invalidate).not.toHaveBeenCalled();
});

it.each([
  "conflict",
  "not_found",
  "request_conflict",
  "name_required",
  "not_connectable",
])("passes on %s without refreshing", async (code) => {
  mocks.rpc.mockResolvedValue({ data: { ok: false, code }, error: null });
  expect(await changeInvitedPageAction(create)).toEqual({ ok: false, code });
  expect(await changeAuthorCreditAction(connect)).toEqual({ ok: false, code });
  expect(mocks.invalidate).not.toHaveBeenCalled();
});

it("keeps a saved change when the list refresh fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.revalidate.mockImplementation(() => {
    throw new Error("cache");
  });
  reply(creditReply(true));
  expect(await changeAuthorCreditAction(connect)).toEqual(creditReply(true));
});
