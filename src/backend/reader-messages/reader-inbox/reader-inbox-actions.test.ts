import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  rpc: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/backend/auth/access/access", () => ({
  getCurrentAccess: mocks.access,
}));
vi.mock("@/backend/infrastructure/supabase/server/server", () => ({
  createServerSupabaseClient: async () => ({ rpc: mocks.rpc }),
}));
import {
  deleteReaderMessageAction,
  setReaderMessageClosedAction,
} from "./reader-inbox-actions";

const target = {
  id: "97000000-0000-4000-8000-000000000001",
  expectedVersion: 2,
};
const state = { ...target, closed: true };
const saved = { ok: true, version: 3, closed: true, changed: true };
const forbidden = { ok: false, code: "forbidden" };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ status: "active", role: "administrator" });
});

it.each([
  ["an author", { status: "active", role: "author" }],
  ["a pending member", { status: "pending" }],
  ["a signed-out visitor", { status: "signed-out" }],
])("refuses %s before the database", async (_name, access) => {
  mocks.access.mockResolvedValue(access);
  expect(await setReaderMessageClosedAction(state)).toEqual(forbidden);
  expect(await deleteReaderMessageAction(target)).toEqual(forbidden);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("lets an editor close but not delete", async () => {
  mocks.access.mockResolvedValue({ status: "active", role: "editor" });
  mocks.rpc.mockResolvedValue({ data: saved, error: null });
  expect(await setReaderMessageClosedAction(state)).toEqual(saved);
  expect(mocks.rpc).toHaveBeenCalledWith("set_reader_message_closed", {
    p_id: target.id,
    p_expected_version: 2,
    p_closed: true,
  });
  expect(mocks.revalidate).toHaveBeenCalledWith("/dashboard", "layout");
  mocks.rpc.mockClear();
  expect(await deleteReaderMessageAction(target)).toEqual(forbidden);
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("lets an administrator delete", async () => {
  mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
  expect(await deleteReaderMessageAction(target)).toEqual({ ok: true });
  expect(mocks.rpc).toHaveBeenCalledWith("delete_reader_message", {
    p_id: target.id,
    p_expected_version: 2,
  });
});

it("rejects forged input, and passes refusals on without refreshing", async () => {
  expect(
    await setReaderMessageClosedAction({ ...state, actor: "x" } as never),
  ).toEqual({ ok: false, code: "invalid_input" });
  expect(mocks.access).not.toHaveBeenCalled();
  mocks.rpc.mockResolvedValue({
    data: { ok: false, code: "conflict" },
    error: null,
  });
  expect(await setReaderMessageClosedAction(state)).toEqual({
    ok: false,
    code: "conflict",
  });
  expect(mocks.revalidate).not.toHaveBeenCalled();
});

it("hides failures, and a failed refresh does not undo a saved change", async () => {
  mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "SQL" } });
  expect(await deleteReaderMessageAction(target)).toEqual({
    ok: false,
    code: "unavailable",
  });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.rpc.mockResolvedValueOnce({ data: saved, error: null });
  mocks.revalidate.mockImplementation(() => {
    throw new Error("refresh failed");
  });
  expect(await setReaderMessageClosedAction(state)).toEqual(saved);
  expect(log).toHaveBeenCalledOnce();
  expect(JSON.stringify(log.mock.calls)).not.toContain(target.id);
  log.mockRestore();
});
