import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ result: vi.fn() }));
vi.mock(
  "@/backend/infrastructure/supabase/public-reader/public-reader",
  () => ({
    createPublicReaderClient: () => ({
      from: () => ({
        select: () => ({ limit: async () => mocks.result() }),
      }),
    }),
  }),
);
import { GET, HEAD } from "./route";
beforeEach(() => vi.resetAllMocks());

it("is 200, shared briefly by the CDN, when the database answers", async () => {
  mocks.result.mockResolvedValue({ error: null });
  const response = await GET();
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("ok");
  expect(response.headers.get("cache-control")).toBe("public, s-maxage=10");
});
it("is 503 for a database error or a thrown failure, and HEAD has no body", async () => {
  mocks.result.mockResolvedValue({ error: { message: "x" } });
  const failed = await GET();
  expect(failed.status).toBe(503);
  expect(failed.headers.get("cache-control")).toBe("private, no-store");
  mocks.result.mockRejectedValue(new Error("down"));
  const head = await HEAD();
  expect(head.status).toBe(503);
  expect(await head.text()).toBe("");
});
