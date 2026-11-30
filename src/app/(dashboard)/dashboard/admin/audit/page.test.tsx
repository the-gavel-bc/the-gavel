import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ guard: vi.fn(), list: vi.fn() }));
vi.mock("@/backend/auth/access/access", () => ({
  requireActiveMembership: mocks.guard,
}));
vi.mock(
  "@/backend/articles/admin-audit/admin-audit",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/backend/articles/admin-audit/admin-audit")
      >();
    return { ...actual, listAuditEvents: mocks.list };
  },
);
import Page from "./page";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.guard.mockResolvedValue({ status: "active", role: "administrator" });
  mocks.list.mockResolvedValue({ items: [], nextCursor: null });
});

it.each(["author", "editor"])(
  "blocks an %s before reading activity",
  async (role) => {
    mocks.guard.mockResolvedValue({ status: "active", role });
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Administrator access required.",
    );
    expect(mocks.list).not.toHaveBeenCalled();
  },
);

it("shows a native action filter and empty state", async () => {
  render(
    await Page({
      searchParams: Promise.resolve({ action: "article.archived" }),
    }),
  );
  expect(
    screen.getByRole("heading", { name: "Article activity" }),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "Archived" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(
    screen.getByText("No article activity matches this filter."),
  ).toBeVisible();
  expect(mocks.list).toHaveBeenCalledWith({ action: "article.archived" });
});

it("maps all to no action filter and gives a safe recovery on bad cursor", async () => {
  render(await Page({ searchParams: Promise.resolve({ action: "all" }) }));
  expect(mocks.list).toHaveBeenCalledWith({});
  mocks.list.mockRejectedValueOnce(new Error("Invalid audit request."));
  render(await Page({ searchParams: Promise.resolve({ cursor: "bad" }) }));
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Unable to load article activity.",
  );
  expect(screen.getByRole("link", { name: "Reset filter" })).toHaveAttribute(
    "href",
    "/dashboard/admin/audit",
  );
});
