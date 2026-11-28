import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  photoAt: null as string | null,
  from: vi.fn(),
}));
vi.mock(
  "@/backend/infrastructure/supabase/public-reader/public-reader",
  () => ({
    createPublicReaderClient: () => ({
      rpc: mocks.rpc,
      from: () => {
        mocks.from();
        const query = {
          select: () => query,
          eq: () => query,
          maybeSingle: async () => ({
            data: { photo_updated_at: mocks.photoAt },
          }),
        };
        return query;
      },
    }),
  }),
);

import { getPublicArticle } from "./public-article";

const article = {
  id: "53000000-0000-0000-0000-000000000035",
  slug: "public-story",
  title: "Public story",
  excerpt: null,
  metaDescription: null,
  publishedAt: "2026-11-09T00:00:00+00:00",
  content: {
    format: "gavel-draft",
    version: 1,
    document: {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Body" }] },
      ],
    },
  },
  section: {
    id: "23000000-0000-0000-0000-000000000035",
    name: "News",
    slug: "news",
  },
  owner: { displayName: "Writer", slug: "writer", biography: null },
  categories: [],
  tags: [],
  contributors: [],
  mainImage: null,
  bodyImages: [],
};

describe("getPublicArticle", () => {
  beforeEach(() => vi.resetAllMocks());
  it("adds the owner's photo URL when they have a photo", async () => {
    mocks.photoAt = "2026-11-01T00:00:00+00:00";
    mocks.rpc.mockResolvedValue({ data: { kind: "ok", article }, error: null });
    const result = await getPublicArticle("public-story");
    mocks.photoAt = null;
    expect(result.kind === "ok" && result.article.owner.photoUrl).toBe(
      `/api/public/profiles/writer/photo?v=${Date.parse("2026-11-01T00:00:00+00:00")}`,
    );
  });

  it("uses the photo timestamp returned with the article and skips the profile read", async () => {
    const at = "2026-11-01T00:00:00+00:00";
    mocks.rpc.mockResolvedValue({
      data: {
        kind: "ok",
        article: {
          ...article,
          owner: { ...article.owner, photoUpdatedAt: at },
        },
      },
      error: null,
    });
    const result = await getPublicArticle("public-story");
    expect(mocks.from).not.toHaveBeenCalled();
    expect(result.kind === "ok" && result.article.owner).toEqual({
      ...article.owner,
      photoUrl: `/api/public/profiles/writer/photo?v=${Date.parse(at)}`,
    });
  });

  it("shows no photo when the returned timestamp is null", async () => {
    mocks.rpc.mockResolvedValue({
      data: {
        kind: "ok",
        article: {
          ...article,
          owner: { ...article.owner, photoUpdatedAt: null },
        },
      },
      error: null,
    });
    const result = await getPublicArticle("public-story");
    expect(mocks.from).not.toHaveBeenCalled();
    expect(result.kind === "ok" && result.article.owner.photoUrl).toBe(
      undefined,
    );
  });

  it("returns validated public detail", async () => {
    mocks.rpc.mockResolvedValue({ data: { kind: "ok", article }, error: null });
    expect(await getPublicArticle("public-story")).toEqual({
      kind: "ok",
      article,
    });
    expect(mocks.rpc).toHaveBeenCalledWith("get_public_article", {
      p_slug: "public-story",
    });
  });
  it("never returns the editor-only file name of a body image", async () => {
    const withImage = {
      ...article,
      content: {
        format: "gavel-draft",
        version: 2,
        document: {
          type: "doc",
          content: [
            {
              type: "image",
              attrs: {
                assetId: "60000000-0000-0000-0000-000000000701",
                alt: "Rally",
                caption: null,
                credit: "Jane",
                name: "jane-doe-arrest.jpg",
              },
            },
          ],
        },
      },
    };
    mocks.rpc.mockResolvedValue({
      data: { kind: "ok", article: withImage },
      error: null,
    });
    const result = await getPublicArticle("public-story");
    expect(JSON.stringify(result)).not.toContain("jane-doe-arrest");
    expect(JSON.stringify(result)).toContain("Jane");
  });
  it("accepts valid text measured in Unicode code points", async () => {
    const unicodeArticle = {
      ...article,
      title: "😀".repeat(240),
      owner: { ...article.owner, biography: "😀".repeat(5000) },
    };
    mocks.rpc.mockResolvedValue({
      data: { kind: "ok", article: unicodeArticle },
      error: null,
    });
    expect(await getPublicArticle("public-story")).toEqual({
      kind: "ok",
      article: unicodeArticle,
    });
  });
  it("does not call the database for malformed slugs", async () => {
    expect(await getPublicArticle("Invalid slug")).toEqual({
      kind: "notFound",
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("hides malformed responses and unexpected fields", async () => {
    mocks.rpc.mockResolvedValue({
      data: { kind: "ok", article: { ...article, object_key: "secret" } },
      error: null,
    });
    expect(await getPublicArticle("public-story")).toEqual({
      kind: "unavailable",
    });
  });
  it("does not return unsupported document content", async () => {
    mocks.rpc.mockResolvedValue({
      data: { kind: "ok", article: { ...article, content: { version: 99 } } },
      error: null,
    });
    expect(await getPublicArticle("public-story")).toEqual({
      kind: "unavailable",
    });
  });
  it("converts errors and thrown exceptions to unavailable", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: null, error: new Error("private error") })
      .mockRejectedValueOnce(new Error("private error"));
    expect(await getPublicArticle("public-story")).toEqual({
      kind: "unavailable",
    });
    expect(await getPublicArticle("public-story")).toEqual({
      kind: "unavailable",
    });
  });
});
