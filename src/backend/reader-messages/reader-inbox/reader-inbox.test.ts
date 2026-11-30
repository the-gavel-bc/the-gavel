import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  require: vi.fn(),
  current: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/backend/auth/access/access", () => ({
  requireActiveMembership: mocks.require,
  getCurrentAccess: mocks.current,
}));
vi.mock("@/backend/infrastructure/supabase/server/server", () => ({
  createServerSupabaseClient: async () => ({ rpc: mocks.rpc }),
}));
import {
  countOpenReaderMessages,
  getReaderMessage,
  listReaderMessages,
} from "./reader-inbox";

const uuid = (n: number) =>
  `97000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = (n: number) => ({
  id: uuid(n),
  kind: "letter",
  sender_name: "Reader",
  subject: `Subject ${n}`,
  created_at: "2026-11-30T12:00:00.123456+00:00",
  closed_at: null,
});
const full = {
  ...row(1),
  sender_email: "reader@example.com",
  body: "Message.",
  edit_version: 2,
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.require.mockResolvedValue({ status: "active", role: "editor" });
  mocks.current.mockResolvedValue({ status: "active", role: "editor" });
});

it("turns authors away before any read", async () => {
  mocks.require.mockResolvedValue({ status: "active", role: "author" });
  await expect(listReaderMessages({ closed: false })).rejects.toThrow(
    "redirect:/dashboard",
  );
  await expect(getReaderMessage(uuid(1))).rejects.toThrow(
    "redirect:/dashboard",
  );
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("pages with a cursor that keeps microseconds and its own list", async () => {
  mocks.rpc.mockResolvedValueOnce({
    data: Array.from({ length: 21 }, (_, n) => row(n + 1)),
    error: null,
  });
  const first = await listReaderMessages({ closed: false });
  expect(first.items).toHaveLength(20);
  expect(mocks.rpc).toHaveBeenLastCalledWith("list_reader_messages", {
    p_closed: false,
    p_limit: 21,
    p_before_at: undefined,
    p_before_id: undefined,
  });
  const cursor = first.nextCursor!;
  mocks.rpc.mockResolvedValueOnce({ data: [row(21)], error: null });
  const second = await listReaderMessages({ closed: false, cursor });
  expect(second.nextCursor).toBeNull();
  expect(mocks.rpc).toHaveBeenLastCalledWith(
    "list_reader_messages",
    expect.objectContaining({
      p_before_at: "2026-11-30T12:00:00.123456+00:00",
      p_before_id: uuid(20),
    }),
  );
  for (const bad of [
    { closed: true, cursor },
    { closed: false, cursor: "bad" },
    { closed: false, cursor: "" },
    { closed: false, cursor: [cursor, cursor] },
  ])
    await expect(listReaderMessages(bad)).rejects.toThrow("Invalid");
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
});

it("refuses a list row that carries an email or message", async () => {
  mocks.rpc.mockResolvedValue({ data: [full], error: null });
  await expect(listReaderMessages({ closed: false })).rejects.toThrow(
    "Unable to load the reader inbox.",
  );
});

it.each([
  ["editor", false],
  ["administrator", true],
])("lets an %s read a message (may delete: %s)", async (role, canDelete) => {
  mocks.require.mockResolvedValue({ status: "active", role });
  mocks.rpc.mockResolvedValue({ data: [full], error: null });
  expect(await getReaderMessage(uuid(1))).toEqual({
    message: {
      id: uuid(1),
      kind: "letter",
      senderName: "Reader",
      senderEmail: "reader@example.com",
      subject: "Subject 1",
      body: "Message.",
      version: 2,
      createdAt: full.created_at,
      closedAt: null,
    },
    canDelete,
  });
});

it("reports missing messages, and hides failures and wrong rows", async () => {
  expect(await getReaderMessage("not-an-id")).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();
  mocks.rpc.mockResolvedValueOnce({ data: [], error: null });
  expect(await getReaderMessage(uuid(1))).toBeNull();
  for (const reply of [
    { data: null, error: { message: "private SQL" } },
    { data: [{ ...full, id: uuid(2) }], error: null },
  ]) {
    mocks.rpc.mockResolvedValueOnce(reply);
    await expect(getReaderMessage(uuid(1))).rejects.toThrow(
      "Unable to load this message.",
    );
  }
});

it("counts for editors and never breaks the navigation", async () => {
  mocks.rpc.mockResolvedValueOnce({ data: 3, error: null });
  expect(await countOpenReaderMessages()).toBe(3);
  mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "gone" } });
  expect(await countOpenReaderMessages()).toBeNull();
  mocks.rpc.mockRejectedValueOnce(new Error("offline"));
  expect(await countOpenReaderMessages()).toBeNull();
  mocks.rpc.mockClear();
  for (const access of [
    { status: "active", role: "author" },
    { status: "pending" },
  ]) {
    mocks.current.mockResolvedValueOnce(access);
    expect(await countOpenReaderMessages()).toBeNull();
  }
  expect(mocks.rpc).not.toHaveBeenCalled();
});
