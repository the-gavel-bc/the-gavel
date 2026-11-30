import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ guard: vi.fn(), list: vi.fn() }));
vi.mock("@/backend/auth/access/access", () => ({
  requireActiveMembership: mocks.guard,
}));
vi.mock(
  "@/backend/taxonomy/admin-taxonomy/admin-taxonomy",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/backend/taxonomy/admin-taxonomy/admin-taxonomy")
      >();
    return { ...actual, listAdminTaxonomy: mocks.list };
  },
);
vi.mock(
  "@/frontend/features/taxonomy/components/admin-taxonomy/create-taxonomy-form",
  () => ({ CreateTaxonomyForm: () => <input aria-label="Typed" /> }),
);
vi.mock(
  "@/frontend/features/taxonomy/components/admin-taxonomy/taxonomy-controls",
  () => ({ TaxonomyControls: () => null }),
);
vi.mock(
  "@/frontend/features/taxonomy/components/admin-taxonomy/tag-controls",
  () => ({ TagControls: () => null }),
);
import Page from "./page";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.guard.mockResolvedValue({ status: "active", role: "administrator" });
  mocks.list.mockResolvedValue({ items: [], nextCursor: null });
});

it.each(["author", "editor"])(
  "blocks a %s before reading the catalog",
  async (role) => {
    mocks.guard.mockResolvedValue({ status: "active", role });
    render(await Page({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Administrator access required.",
    );
    expect(mocks.list).not.toHaveBeenCalled();
  },
);

it("sends a pending or signed-out visitor away before reading the catalog", async () => {
  mocks.guard.mockRejectedValue(new Error("NEXT_REDIRECT"));
  await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow(
    "NEXT_REDIRECT",
  );
  expect(mocks.list).not.toHaveBeenCalled();
});

it("lets an administrator read the catalog", async () => {
  render(await Page({ searchParams: Promise.resolve({}) }));
  expect(mocks.list).toHaveBeenCalledOnce();
  expect(screen.getByText("No items in this catalog.")).toBeVisible();
});

it("starts a new create form when the tab changes", async () => {
  const { rerender } = render(
    await Page({ searchParams: Promise.resolve({}) }),
  );
  await userEvent.type(screen.getByLabelText("Typed"), "Sports");
  rerender(await Page({ searchParams: Promise.resolve({ kind: "category" }) }));
  expect(screen.getByLabelText("Typed")).toHaveValue("");
});
