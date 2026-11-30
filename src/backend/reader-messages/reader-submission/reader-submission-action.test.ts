import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), create: vi.fn() }));
vi.mock("@/backend/infrastructure/supabase/service/service", () => ({
  createServiceSupabaseClient: mocks.create,
}));
import { emptyReaderSubmission } from "@/shared/reader-messages/reader-submission/reader-submission";
import { submitReaderMessageAction } from "./reader-submission-action";

const requestId = "96000000-0000-4000-8000-000000000001";
const values = {
  kind: "question",
  name: "Private Name ",
  email: "private@example.com",
  subject: "Private subject",
  body: "Private\r\nbody",
};
const send = (extra: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [name, value] of Object.entries({
    requestId,
    ...values,
    ...extra,
  }))
    form.set(name, value);
  return submitReaderMessageAction(emptyReaderSubmission("ignored"), form);
};
const reply = (data: unknown) =>
  mocks.rpc.mockResolvedValueOnce({ data, error: null });
let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.resetAllMocks();
  mocks.create.mockReturnValue({ rpc: mocks.rpc });
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  // No outcome may log anything a reader typed.
  expect(JSON.stringify(logged.mock.calls)).not.toMatch(/private/iu);
  vi.unstubAllEnvs();
});

it.each([false, true])(
  "confirms a saved message and returns none of it (replayed: %s)",
  async (replayed) => {
    reply({ ok: true, replayed });
    expect(await send()).toEqual({
      ...emptyReaderSubmission(requestId),
      status: "sent",
    });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("submit_reader_message", {
      p_request_id: requestId,
      p_kind: "question",
      p_name: "Private Name",
      p_email: "private@example.com",
      p_subject: "Private subject",
      p_body: "Private\nbody",
    });
  },
);

it("sends nothing from previews, filled traps or invalid forms, and keeps the text", async () => {
  expect(await send({ leave_blank: "spam" })).toMatchObject({
    status: "editing",
    problem: "trap",
    values,
  });
  expect(await send({ email: "bad" })).toMatchObject({
    status: "editing",
    problem: "invalid",
    values: { ...values, email: "bad" },
    errors: { email: expect.any(String) },
  });
  for (const environment of ["preview", "development"]) {
    vi.stubEnv("VERCEL_ENV", environment);
    expect(await send()).toMatchObject({ problem: "failed", values });
  }
  expect(mocks.create).not.toHaveBeenCalled();
});

it("accepts messages in production", async () => {
  vi.stubEnv("VERCEL_ENV", "production");
  reply({ ok: true, replayed: false });
  expect((await send()).status).toBe("sent");
});

it.each([
  ["rate_limited", "rate_limited"],
  ["retryable", "busy"],
  ["invalid_input", "failed"],
])("keeps the form editable after %s", async (code, problem) => {
  reply({ ok: false, code });
  expect(await send()).toEqual({
    status: "editing",
    requestId,
    values,
    errors: {},
    problem,
  });
});

it("gives different content a new ID after a conflict", async () => {
  reply({ ok: false, code: "request_conflict" });
  const state = await send();
  expect(state).toMatchObject({ problem: "already_used", values });
  expect(state.requestId).toMatch(/^[0-9a-f-]{36}$/u);
  expect(state.requestId).not.toBe(requestId);
});

it("replaces an unusable request ID", async () => {
  reply({ ok: true, replayed: false });
  await send({ requestId: "nope" });
  expect(mocks.rpc.mock.calls[0][1].p_request_id).toMatch(/^[0-9a-f-]{36}$/u);
});

it("locks the same ID and content when the outcome is unknown", async () => {
  const unconfirmed = { status: "unconfirmed", requestId, values, errors: {} };
  mocks.rpc.mockRejectedValueOnce(new Error("Private network detail"));
  expect(await send()).toEqual(unconfirmed);
  mocks.rpc.mockResolvedValueOnce({
    data: null,
    error: { message: "Private database detail" },
  });
  expect(await send()).toEqual(unconfirmed);
  reply({ ok: true });
  expect(await send()).toEqual(unconfirmed);
});

it("stays locked until a retry gives a definite answer", async () => {
  reply({ ok: false, code: "retryable" });
  expect(await send({ retry: "1" })).toMatchObject({
    status: "unconfirmed",
    requestId,
    values,
  });
  mocks.create.mockImplementationOnce(() => {
    throw new Error("Private key detail");
  });
  expect((await send({ retry: "1" })).status).toBe("unconfirmed");
  // The database checks for a saved copy before its limits, so a limit means
  // the first try was not saved.
  reply({ ok: false, code: "rate_limited" });
  expect((await send({ retry: "1" })).status).toBe("editing");
  reply({ ok: true, replayed: true });
  expect((await send({ retry: "1" })).status).toBe("sent");
});

it("keeps the form editable when the server is not configured", async () => {
  mocks.create.mockImplementationOnce(() => {
    throw new Error("Private key detail");
  });
  expect(await send()).toMatchObject({
    status: "editing",
    problem: "failed",
    values,
  });
});
