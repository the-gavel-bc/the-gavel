import { beforeEach, expect, it, vi } from "vitest";
import {
  access,
  articleId,
  profileId,
  queryTestClient,
} from "@/backend/articles/draft-queries/draft-query-test-client";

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
import { listMembers, normalizeMemberSearchParams } from "./member-directory";

let http: ReturnType<typeof queryTestClient>;
const row = {
  key: articleId,
  user_id: null,
  invitation_id: articleId,
  email: "new@bc.edu",
  display_name: null,
  role: "author",
  state: "invited",
  edit_version: 1,
  eligible: true,
};
beforeEach(() => {
  vi.clearAllMocks();
  http = queryTestClient();
  mocks.client.mockResolvedValue(http.client);
  mocks.guard.mockResolvedValue({ ...access, role: "administrator" });
});

it("returns a bounded page of staff and whether there is another", async () => {
  http.respond([row, { ...row, key: profileId, email: "z@bc.edu" }]);
  const page = await listMembers({ state: "invited", pageSize: 1, q: " new " });
  expect(page.items).toEqual([
    {
      key: articleId,
      userId: null,
      invitationId: articleId,
      email: "new@bc.edu",
      displayName: null,
      role: "author",
      state: "invited",
      version: 1,
      eligible: true,
    },
  ]);
  expect(page).toMatchObject({ page: 1, hasNext: true });
  const call = http.network.mock.calls[0];
  expect(new URL(String(call[0])).pathname).toContain("/rpc/list_staff");
  expect(JSON.parse(String(call[1]?.body))).toMatchObject({
    p_limit: 2,
    p_state: "invited",
    p_search: "new",
  });
});

const people = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => {
    const n = String(from + index).padStart(3, "0");
    return { ...row, key: `key-${n}`, email: `P${n}@bc.edu` };
  });
const requests = () =>
  http.network.mock.calls.map((call) => JSON.parse(String(call[1]?.body)));

it("reads forward in bounded batches to reach a page, keeping the filters", async () => {
  http.respond(people(0, 51));
  http.respond(people(51, 25));
  const page = await listMembers({ state: "invited", q: "bc", page: "3" });
  expect(page).toMatchObject({ page: 3, hasNext: true });
  expect(page.items.map(({ key }) => key)).toEqual(
    people(50, 25).map(({ key }) => key),
  );
  expect(requests()).toMatchObject([
    { p_limit: 51, p_state: "invited", p_search: "bc" },
    {
      p_limit: 25,
      p_state: "invited",
      p_search: "bc",
      p_after_email: "p050@bc.edu",
      p_after_key: "key-050",
    },
  ]);
  expect(requests()[0]).not.toHaveProperty("p_after_key");
});

it("shows the last page when the list has become shorter", async () => {
  http.respond(people(0, 50));
  const page = await listMembers({ page: "9" });
  expect(page).toMatchObject({ page: 2, hasNext: false });
  expect(page.items.map(({ key }) => key)).toEqual(
    people(25, 25).map(({ key }) => key),
  );
  expect(requests()).toHaveLength(1);
  http.respond([]);
  expect(await listMembers({ page: "2" })).toEqual({
    items: [],
    page: 1,
    hasNext: false,
  });
});

it.each(["author", "editor"])(
  "rejects malformed filters and an %s before any RPC",
  async (role) => {
    for (const input of [
      { state: "pending" },
      { pageSize: 51 },
      { page: "bad" },
      { page: "0" },
      { page: "1.5" },
      { page: "41" },
      { role: "owner" },
    ])
      await expect(listMembers(input)).rejects.toThrow(
        "Invalid membership list request.",
      );
    expect(mocks.guard).not.toHaveBeenCalled();
    mocks.guard.mockResolvedValue({ ...access, role });
    await expect(listMembers({})).rejects.toThrow(
      "Administrator access required.",
    );
    expect(http.network).not.toHaveBeenCalled();
  },
);

it("ignores unknown and repeated query parameters safely", () => {
  expect(
    normalizeMemberSearchParams({
      role: ["author", "administrator"],
      state: ["invited"],
      q: "same",
      page: ["1", "2"],
      cursor: "ignored",
    }),
  ).toEqual({
    role: "__invalid__",
    page: "__invalid__",
    state: "invited",
    q: "same",
  });
});

it("masks database errors and malformed identity rows", async () => {
  http.respond({ message: "private Auth table" }, 500);
  await expect(listMembers({})).rejects.toThrow("Unable to load memberships.");
  http.respond([{ ...row, state: "owner" }]);
  await expect(listMembers({})).rejects.toThrow("Unable to load memberships.");
});
