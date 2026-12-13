import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  result: { data: [] as unknown, error: null as unknown },
  calls: [] as unknown[][],
}));
vi.mock(
  "@/backend/infrastructure/supabase/public-reader/public-reader",
  () => ({
    createPublicReaderClient: () => {
      const query = {
        select: (...args: unknown[]) => (
          mocks.calls.push(["select", ...args]),
          query
        ),
        in: (...args: unknown[]) => (mocks.calls.push(["in", ...args]), query),
        eq: async (...args: unknown[]) => (
          mocks.calls.push(["eq", ...args]),
          mocks.result
        ),
      };
      return { from: () => query };
    },
  }),
);

import { getBylineAuthors } from "./byline-authors";

const profile = (slug: string, biography: string | null = "Bio") => ({
  display_name: slug.toUpperCase(),
  slug,
  biography,
  photo_updated_at: null,
});
const writer = (slug: string | null, displayOrder: number) => ({
  displayName: `Writer ${slug}`,
  slug,
  role: "writer" as const,
  displayOrder,
});
const owner = { displayName: "Owner", slug: "owner", biography: "Owner bio" };

beforeEach(() => {
  mocks.calls = [];
  mocks.result = { data: [], error: null };
});

it("reads only the credited writers, in byline order, never the owner", async () => {
  mocks.result.data = [profile("b"), profile("a")];
  const authors = await getBylineAuthors({
    owner,
    contributors: [
      writer("b", 1),
      { ...writer("editor", 0), role: "editor" },
      writer("a", 0),
      writer(null, 2),
      writer("a", 3),
    ],
  });
  expect(mocks.calls).toContainEqual(["in", "slug", ["a", "b"]]);
  expect(mocks.calls).toContainEqual(["eq", "active", true]);
  expect(authors.map((a) => a.slug)).toEqual(["a", "b"]);
  expect(authors[0]).toEqual({
    displayName: "A",
    slug: "a",
    biography: "Bio",
    photoUrl: null,
  });
});

it("uses the owner when no writer is credited", async () => {
  mocks.result.data = [
    { ...profile("owner"), photo_updated_at: "2026-11-01T00:00:00+00:00" },
  ];
  const [author] = await getBylineAuthors({ owner, contributors: [] });
  expect(mocks.calls).toContainEqual(["in", "slug", ["owner"]]);
  expect(author?.photoUrl).toBe(
    `/api/public/profiles/owner/photo?v=${Date.parse("2026-11-01T00:00:00+00:00")}`,
  );
});

it("makes no read when nobody in the byline has a page", async () => {
  expect(
    await getBylineAuthors({ owner, contributors: [writer(null, 0)] }),
  ).toEqual([]);
  expect(mocks.calls).toEqual([]);
});

it("returns no one when the read fails or returns unexpected data", async () => {
  const article = { owner, contributors: [writer("a", 0)] };
  mocks.result = { data: null, error: { message: "down" } };
  expect(await getBylineAuthors(article)).toEqual([]);
  mocks.result = { data: [{ ...profile("a"), email: "x" }], error: null };
  expect(await getBylineAuthors(article)).toEqual([]);
});
