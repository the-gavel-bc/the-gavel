import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ read: vi.fn(), moderate: vi.fn() }));
vi.mock(
  "@/backend/profiles/profile-moderation/profile-moderation-actions",
  () => ({
    readProfileModerationAction: mocks.read,
    moderateProfileAction: mocks.moderate,
  }),
);
import { ProfileModeration } from "./profile-moderation";

const USER = "00000000-0000-4000-8000-000000000001";
async function open() {
  render(<ProfileModeration userId={USER} name="Jane Doe" />);
  await userEvent.click(screen.getByText("Moderate public profile"));
  await screen.findByRole("button", { name: "Save profile settings" });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.read.mockResolvedValue({ version: 3, hidden: false });
  mocks.moderate.mockResolvedValue({ ok: true, version: 4, hidden: false });
});

it("hiding the page alone needs no confirmation", async () => {
  await open();
  await userEvent.click(screen.getByLabelText("Hide public author page"));
  await userEvent.click(
    screen.getByRole("button", { name: "Save profile settings" }),
  );
  await waitFor(() => expect(mocks.moderate).toHaveBeenCalledOnce());
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});

it("clearing a biography names the person and sends nothing until confirmed", async () => {
  await open();
  await userEvent.click(screen.getByLabelText(/Clear biography/));
  await userEvent.click(
    screen.getByRole("button", { name: "Save profile settings" }),
  );
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent(
    "The biography will be cleared for Jane Doe",
  );
  expect(dialog).toHaveTextContent("cannot be undone");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(mocks.moderate).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole("button", { name: "Save profile settings" }),
  );
  await userEvent.click(
    await screen.findByRole("button", { name: "Apply changes" }),
  );
  await waitFor(() =>
    expect(mocks.moderate).toHaveBeenCalledWith(
      expect.objectContaining({ clearBiography: true, userId: USER }),
    ),
  );
});

it("a retry after a lost response is not asked again and reuses its request ID", async () => {
  mocks.moderate.mockResolvedValueOnce({ ok: false, code: "unavailable" });
  await open();
  await userEvent.click(screen.getByLabelText(/Reset display name/));
  await userEvent.click(
    screen.getByRole("button", { name: "Save profile settings" }),
  );
  await userEvent.click(
    await screen.findByRole("button", { name: "Apply changes" }),
  );
  const retry = await screen.findByRole("button", {
    name: "Retry profile update",
  });
  await userEvent.click(retry);
  await waitFor(() => expect(mocks.moderate).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(mocks.moderate.mock.calls[1][0].requestId).toBe(
    mocks.moderate.mock.calls[0][0].requestId,
  );
});
