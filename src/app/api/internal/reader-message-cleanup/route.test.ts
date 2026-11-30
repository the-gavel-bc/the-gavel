import { afterEach, beforeEach, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/backend/infrastructure/supabase/service/service", () => ({
  createServiceSupabaseClient: () => ({ rpc }),
}));

import { GET } from "./route";

const key = "x".repeat(32);
const request = (secret?: string) =>
  new Request("https://gavel.example/api/internal/reader-message-cleanup", {
    headers: secret ? { authorization: `Bearer ${secret}` } : undefined,
  });

beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("CRON_SECRET", key);
  rpc.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

it("deletes nothing for previews or unauthorized requests", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await GET(request())).status).toBe(401);
  expect((await GET(request("y".repeat(32)))).status).toBe(401);
  vi.stubEnv("VERCEL_ENV", "preview");
  expect((await GET(request(key))).status).toBe(404);
  expect(rpc).not.toHaveBeenCalled();
});

it("runs one batch and returns only a count", async () => {
  rpc.mockResolvedValue({ data: { ok: true, deleted: 2 }, error: null });
  const response = await GET(request(key));
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ ok: true, deleted: 2 });
  expect(rpc).toHaveBeenCalledExactlyOnceWith(
    "delete_expired_reader_messages",
    { p_limit: 1000 },
  );
});

it("reports every failure without private details", async () => {
  rpc
    .mockResolvedValueOnce({ data: null, error: { message: "private" } })
    .mockResolvedValueOnce({
      data: { ok: true, deleted: 1, subject: "private" },
      error: null,
    })
    .mockRejectedValueOnce(new Error("private"));
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await GET(request(key));
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: false });
  }
});
