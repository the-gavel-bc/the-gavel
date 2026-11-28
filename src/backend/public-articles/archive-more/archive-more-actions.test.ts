import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  archive: vi.fn(),
  list: vi.fn(),
}));
vi.mock("../public-archive/public-archive", () => ({
  getPublicArchive: mocks.archive,
}));
vi.mock("../article-list/article-list", () => ({
  listPublicArticles: mocks.list,
}));
import { loadMoreArchiveArticles } from "./archive-more-actions";

const ok = (href: string) => ({
  kind: "ok",
  archive: { href },
  items: [],
  nextCursor: "next",
  continuation: true,
});
beforeEach(() => vi.clearAllMocks());

it.each([
  [
    "/sections/news",
    () =>
      expect(mocks.archive).toHaveBeenCalledWith("section", "news", "", "c"),
  ],
  [
    "/sections/news/categories/campus",
    () =>
      expect(mocks.archive).toHaveBeenCalledWith(
        "category",
        "news",
        "campus",
        "c",
      ),
  ],
  [
    "/letters",
    () => expect(mocks.archive).toHaveBeenCalledWith("letters", "", "", "c"),
  ],
  [
    "/tags/bc",
    () =>
      expect(mocks.list).toHaveBeenCalledExactlyOnceWith({
        scope: { kind: "tag", slug: "bc" },
        limit: 12,
        cursor: "c",
      }),
  ],
  [
    "/authors/jane",
    () =>
      expect(mocks.list).toHaveBeenCalledExactlyOnceWith({
        scope: { kind: "author", slug: "jane" },
        limit: 12,
        cursor: "c",
      }),
  ],
])("reads the next page of %s", async (href, check) => {
  for (const mock of Object.values(mocks)) mock.mockResolvedValue(ok(href));
  expect(await loadMoreArchiveArticles(href, "c")).toEqual({
    ok: true,
    items: [],
    nextCursor: "next",
  });
  check();
});

it.each([
  "/articles/x",
  "/sections/News",
  "https://evil.test/sections/news",
  "/sections/news?x=1",
  5,
])("refuses an address that is not an archive: %s", async (href) => {
  expect(await loadMoreArchiveArticles(href, "c")).toEqual({ ok: false });
  expect(mocks.archive).not.toHaveBeenCalled();
});

it("refuses a bad cursor and an archive answered under another address", async () => {
  expect(await loadMoreArchiveArticles("/sections/news", "")).toEqual({
    ok: false,
  });
  mocks.archive.mockResolvedValue(ok("/letters"));
  expect(await loadMoreArchiveArticles("/sections/letters", "c")).toEqual({
    ok: false,
  });
  mocks.archive.mockResolvedValue({
    kind: "invalid",
    archive: { href: "/sections/news" },
  });
  expect(await loadMoreArchiveArticles("/sections/news", "c")).toEqual({
    ok: false,
  });
});
