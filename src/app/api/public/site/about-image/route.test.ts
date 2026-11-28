import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock(
  "@/backend/infrastructure/supabase/public-reader/public-reader",
  () => ({ createPublicReaderClient: () => ({ rpc: mocks.rpc }) }),
);
import { GET, HEAD } from "./route";

const webp = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([4, 0, 0, 0]),
  Buffer.from("WEBP"),
]);
const hex = (bytes: Buffer) => `\\x${bytes.toString("hex")}`;
const req = (query = "") => new Request(`http://x/${query}`);
beforeEach(() => vi.resetAllMocks());

it("serves the stored image with the five-minute public cache", async () => {
  mocks.rpc.mockResolvedValue({ data: [{ bytes: hex(webp) }], error: null });
  const response = await GET(req());
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/webp");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("cache-control")).toBe(
    "public, max-age=300, s-maxage=300, must-revalidate, proxy-revalidate",
  );
  expect(Buffer.from(await response.arrayBuffer()).equals(webp)).toBe(true);
});

it("HEAD returns the length and no body", async () => {
  mocks.rpc.mockResolvedValue({ data: [{ bytes: hex(webp) }], error: null });
  const response = await HEAD(req());
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("");
  expect(response.headers.get("content-length")).toBe(String(webp.length));
});

it("missing, empty, oversized and failed reads are never cached", async () => {
  const cases: Array<[unknown, number]> = [
    [{ data: [], error: null }, 404],
    [{ data: [{ bytes: "abc" }], error: null }, 404],
    [{ data: [{ bytes: "\\x" }], error: null }, 404],
    [{ data: [{ bytes: hex(Buffer.alloc(1_048_577)) }], error: null }, 404],
    [{ data: null, error: { message: "x" } }, 503],
  ];
  for (const [result, status] of cases) {
    mocks.rpc.mockResolvedValue(result);
    const response = await GET(req());
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  }
  mocks.rpc.mockRejectedValue(new Error("down"));
  const thrown = await GET(req());
  expect(thrown.status).toBe(503);
  expect(thrown.headers.get("cache-control")).toBe("private, no-store");
});

it("404s any query but one digits-only v before reading anything", async () => {
  mocks.rpc.mockResolvedValue({ data: [{ bytes: hex(webp) }], error: null });
  expect((await GET(req("?v=123"))).status).toBe(200);
  mocks.rpc.mockClear();
  for (const q of ["?x=1", "?v=1&v=2", "?v=abc", "?v=1&w=2"]) {
    const response = await GET(req(q));
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  }
  expect(mocks.rpc).not.toHaveBeenCalled();
});
