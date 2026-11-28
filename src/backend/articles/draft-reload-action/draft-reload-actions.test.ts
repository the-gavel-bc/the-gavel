import { beforeEach, expect, it, vi } from "vitest";
import { baseDraft } from "../../../shared/articles/draft-contract/draft-test-cases";
const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  detail: vi.fn(),
}));
vi.mock("@/backend/auth/access/access", () => ({
  getCurrentAccess: mocks.access,
}));
vi.mock("../draft-queries/draft-queries", () => ({
  getDraftEditorData: mocks.detail,
}));
import { reviewDraftAction } from "./draft-reload-actions";
const detail = {
  kind: "editable",
  articleId: baseDraft.sectionId,
  version: 2,
  updatedAt: "2026-10-28T12:00:00Z",
  draft: baseDraft,
  unavailableSelections: {
    sectionId: null,
    categoryIds: [],
    tagIds: [],
    contributorIds: [],
  },
};
const options = { sections: [], categories: [], tags: [], contributors: [] };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ status: "active" });
  mocks.detail.mockResolvedValue({ detail, options });
});
it("checks current access and rejects malformed IDs before reading private records", async () => {
  expect(await reviewDraftAction("bad")).toEqual({
    ok: false,
    code: "invalid_input",
  });
  mocks.access.mockResolvedValue({ status: "pending" });
  expect(await reviewDraftAction(baseDraft.sectionId)).toEqual({
    ok: false,
    code: "forbidden",
  });
  expect(mocks.detail).not.toHaveBeenCalled();
});
it("returns checked private detail and eligible choices", async () => {
  expect(await reviewDraftAction(baseDraft.sectionId)).toEqual({
    ok: true,
    detail,
    options,
  });
  expect(mocks.detail).toHaveBeenCalledWith(baseDraft.sectionId);
  expect(mocks.detail).toHaveBeenCalledTimes(1);
});
it.each([
  { kind: "notFound" },
  { kind: "readOnly", status: "published" },
  { kind: "unsupportedContent" },
])("preserves non-editable $kind without returning catalogs", async (value) => {
  mocks.detail.mockResolvedValue({ detail: value, options: null });
  expect(await reviewDraftAction(baseDraft.sectionId)).toEqual({
    ok: true,
    detail: value,
    options: null,
  });
  expect(mocks.detail).toHaveBeenCalledTimes(1);
});
it("keeps read failures and access loss safe without navigating the editor away", async () => {
  mocks.detail.mockRejectedValue(new Error("private SQL or access redirect"));
  expect(await reviewDraftAction(baseDraft.sectionId)).toEqual({
    ok: false,
    code: "unavailable",
  });
});
