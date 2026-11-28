import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ profile: vi.fn() }));
vi.mock("@/backend/profiles/own-profile/own-profile", () => ({
  getOwnProfile: mocks.profile,
}));
vi.mock(
  "@/frontend/features/profiles/components/profile/own-profile-form",
  () => ({ OwnProfileForm: () => <p>profile form</p> }),
);
import Page from "./page";

beforeEach(() => vi.clearAllMocks());

it("renders no form when access is refused by a redirect", async () => {
  // The query itself enforces membership; the page must not swallow redirects.
  mocks.profile.mockRejectedValue(
    Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/access-pending;307;",
    }),
  );
  await expect(Page()).rejects.toThrow("NEXT_REDIRECT");
});

it("shows a safe error without details when the profile cannot load", async () => {
  mocks.profile.mockRejectedValue(new Error("private database detail"));
  render(await Page());
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Unable to load your profile.",
  );
  expect(screen.queryByText(/private/)).toBeNull();
  expect(screen.queryByText("profile form")).toBeNull();
});
