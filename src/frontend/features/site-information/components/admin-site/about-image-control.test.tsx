import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  remove: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/backend/site-information/about-image/about-image-actions", () => ({
  saveAboutImageAction: mocks.save,
  removeAboutImageAction: mocks.remove,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));
import { AboutImageControl } from "./about-image-control";

const photo = () => new File(["x"], "staff.png", { type: "image/png" });
const image = { alt: "The newsroom", url: "/api/public/site/about-image?v=1" };
const alt = () => screen.getByLabelText("Image description (alt text)");
const file = () =>
  screen.getByLabelText<HTMLInputElement>("About page image file");
beforeEach(() => vi.resetAllMocks());

it.each([
  ["blank", "   "],
  ["markup", "<b>Staff</b>"],
])(
  "asks for a usable description before opening the picker (%s)",
  async (_name, value) => {
    render(<AboutImageControl image={null} />);
    const opened = vi.spyOn(file(), "click");
    await userEvent.type(alt(), value);
    await userEvent.click(screen.getByRole("button", { name: "Add image" }));
    expect(opened).not.toHaveBeenCalled();
    expect(alt()).toHaveFocus();
    expect(alt()).toBeInvalid();
    expect(alt()).toHaveAccessibleDescription(/Describe the image/);

    await userEvent.clear(alt());
    await userEvent.type(alt(), "Staff at work");
    expect(alt()).toBeValid();
    await userEvent.click(screen.getByRole("button", { name: "Add image" }));
    expect(opened).toHaveBeenCalledOnce();
  },
);

it("saves the chosen image with its description", async () => {
  mocks.save.mockResolvedValue({ ok: true });
  render(<AboutImageControl image={null} />);
  await userEvent.type(alt(), "Staff at work");
  await userEvent.upload(file(), photo());
  expect(await screen.findByText("Image saved.")).toBeVisible();
  const sent = mocks.save.mock.calls[0][0] as FormData;
  expect(sent.get("alt")).toBe("Staff at work");
  expect(sent.get("image")).toBeInstanceOf(File);
  expect(mocks.refresh).toHaveBeenCalledOnce();
});

it("points at the description when the server refuses it", async () => {
  mocks.save.mockResolvedValue({ ok: false, code: "invalid_input" });
  render(<AboutImageControl image={null} />);
  await userEvent.type(alt(), "Staff at work");
  await userEvent.upload(file(), photo());
  await waitFor(() => expect(alt()).toBeInvalid());
  expect(alt()).toHaveFocus();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps the unseen file picker out of the tab order", () => {
  render(<AboutImageControl image={image} />);
  expect(file()).toHaveAttribute("tabindex", "-1");
});

it("says the removal failed, not the save, and keeps the description", async () => {
  mocks.remove.mockResolvedValue({ ok: false, code: "unavailable" });
  render(<AboutImageControl image={image} />);
  await userEvent.click(screen.getByRole("button", { name: "Remove image" }));
  expect(mocks.remove).not.toHaveBeenCalled();
  await userEvent.click(
    (await screen.findAllByRole("button", { name: "Remove image" })).at(-1)!,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The image could not be removed. Try again.",
  );
  expect(alt()).toHaveValue("The newsroom");
});
