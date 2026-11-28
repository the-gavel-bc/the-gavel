import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ read: vi.fn(), resize: vi.fn() }));
vi.mock("@/backend/public-media/public-media", () => ({
  readPublicMedia: mocks.read,
}));
vi.mock("@/backend/public-media/resize-public-image", () => ({
  resizePublicImage: mocks.resize,
}));
import { GET } from "./route";
const context = {
  params: Promise.resolve({ articleId: "article", assetId: "asset" }),
};
beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.useRealTimers());

function saturate() {
  mocks.read.mockResolvedValue({ kind: "ok", bytes: new Uint8Array([1]) });
  const release: Array<() => void> = [];
  mocks.resize.mockImplementation(
    () =>
      new Promise((resolve) => {
        release.push(() => resolve(new Uint8Array([9])));
      }),
  );
  return release;
}
const request = () => new Request("https://example.com/x?w=480");

it("a third concurrent resize waits for a slot instead of failing", async () => {
  const release = saturate();
  const first = GET(request(), context);
  const second = GET(request(), context);
  await vi.waitFor(() => expect(release).toHaveLength(2));
  const third = GET(request(), context);
  release[0]();
  expect((await first).status).toBe(200);
  await vi.waitFor(() => expect(release).toHaveLength(3));
  release[1]();
  release[2]();
  expect((await second).status).toBe(200);
  expect((await third).status).toBe(200);
});

it("a resize that finds no slot within the wait gets an uncached 503 with Retry-After", async () => {
  vi.useFakeTimers();
  const release = saturate();
  const first = GET(request(), context);
  const second = GET(request(), context);
  await vi.waitFor(() => expect(release).toHaveLength(2));
  const pending = GET(request(), context);
  await vi.advanceTimersByTimeAsync(2100);
  const third = await pending;
  expect(third.status).toBe(503);
  expect(third.headers.get("retry-after")).toBe("1");
  expect(third.headers.get("cache-control")).toBe("private, no-store");
  release.forEach((done) => done());
  expect((await first).status).toBe(200);
  expect((await second).status).toBe(200);
  mocks.resize.mockResolvedValue(new Uint8Array([9]));
  expect((await GET(request(), context)).status).toBe(200);
});
