import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  setClosed: vi.fn(),
  remove: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("@/backend/reader-messages/reader-inbox/reader-inbox-actions", () => ({
  setReaderMessageClosedAction: mocks.setClosed,
  deleteReaderMessageAction: mocks.remove,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }),
}));
import { ReaderMessageView } from "./reader-message-view";

const message = {
  id: "97000000-0000-4000-8000-000000000001",
  kind: "letter" as const,
  senderName: "<b>Reader</b>",
  senderEmail: "reader+news&cc=x@example.com",
  subject: "Hello & welcome?cc=all",
  body: "Line one.\n\n<script>alert(1)</script> https://evil.test [x](https://evil.test)",
  version: 2,
  createdAt: "2026-11-30T17:00:00+00:00",
  closedAt: null as string | null,
};
const button = (name: string) => screen.getByRole("button", { name });
beforeEach(() => vi.resetAllMocks());

it("shows everything a reader typed as plain text", () => {
  const { container } = render(
    <ReaderMessageView message={message} canDelete={false} />,
  );
  expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toHaveTextContent(
    "https://evil.test",
  );
  expect(screen.getByText("<b>Reader</b>")).toBeVisible();
  expect(screen.getByText("Email not verified")).toBeVisible();
  expect(container.querySelector("script,b,img")).toBeNull();
  // Reply is the only link, and typed text cannot add mail fields to it.
  const links = screen.getAllByRole("link");
  expect(links).toHaveLength(1);
  const href = links[0].getAttribute("href")!;
  expect(href).toBe(
    "mailto:reader%2Bnews%26cc%3Dx@example.com?subject=Re%3A%20Hello%20%26%20welcome%3Fcc%3Dall",
  );
  expect([...new URL(href).searchParams.keys()]).toEqual(["subject"]);
});

it("offers deletion to administrators only", () => {
  const { rerender } = render(
    <ReaderMessageView message={message} canDelete={false} />,
  );
  expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull();
  rerender(<ReaderMessageView message={message} canDelete />);
  expect(button("Delete message")).toBeVisible();
});

it("retries a lost reply with the same request, then uses the new state", async () => {
  mocks.setClosed
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({
      ok: true,
      version: 3,
      closed: true,
      changed: false,
    });
  const { rerender } = render(
    <ReaderMessageView message={message} canDelete={false} />,
  );
  await userEvent.click(button("Close message"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
  await userEvent.click(button("Close message"));
  expect(await screen.findByText("Message closed.")).toBeVisible();
  expect(mocks.setClosed.mock.calls[1]).toEqual(mocks.setClosed.mock.calls[0]);
  expect(mocks.refresh).toHaveBeenCalledOnce();

  rerender(
    <ReaderMessageView
      message={{
        ...message,
        version: 3,
        closedAt: "2026-11-30T18:00:00+00:00",
      }}
      canDelete={false}
    />,
  );
  mocks.setClosed.mockResolvedValueOnce({
    ok: true,
    version: 4,
    closed: false,
    changed: true,
  });
  await userEvent.click(button("Reopen message"));
  expect(mocks.setClosed).toHaveBeenLastCalledWith({
    id: message.id,
    expectedVersion: 3,
    closed: false,
  });
});

it("keeps focus on the button and ignores extra presses while saving", async () => {
  let finish!: (value: unknown) => void;
  mocks.setClosed.mockReturnValue(new Promise((done) => (finish = done)));
  render(<ReaderMessageView message={message} canDelete />);
  button("Close message").focus();
  await userEvent.keyboard("{Enter}");
  expect(screen.getByRole("status")).toHaveTextContent("Closing message…");
  expect(button("Close message")).toHaveAttribute("aria-disabled", "true");
  expect(button("Close message")).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await userEvent.click(button("Delete message"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  button("Close message").focus();
  finish({ ok: true, version: 3, closed: true, changed: true });
  expect(await screen.findByText("Message closed.")).toBeVisible();
  expect(button("Close message")).toHaveFocus();
  expect(mocks.setClosed).toHaveBeenCalledOnce();
});

it("offers a reload after someone else changes the message", async () => {
  mocks.setClosed.mockResolvedValue({ ok: false, code: "conflict" });
  render(<ReaderMessageView message={message} canDelete={false} />);
  await userEvent.click(button("Close message"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Someone else changed this message.",
  );
  await userEvent.click(button("Reload message"));
  expect(mocks.refresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("deletes only after confirming, then returns to the same list", async () => {
  mocks.remove.mockResolvedValue({ ok: true });
  render(
    <ReaderMessageView
      message={{ ...message, closedAt: "2026-11-30T18:00:00+00:00" }}
      canDelete
    />,
  );
  await userEvent.click(button("Delete message"));
  await userEvent.click(
    await screen.findByRole("button", { name: "Keep message" }),
  );
  expect(mocks.remove).not.toHaveBeenCalled();
  await userEvent.click(button("Delete message"));
  await userEvent.click(
    await screen.findByRole("button", { name: "Delete permanently" }),
  );
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledWith(
      "/dashboard/inbox?state=closed&deleted=1",
    ),
  );
  // Nothing more can be sent for a message that is gone.
  expect(button("Delete message")).toHaveAttribute("aria-disabled", "true");
  await userEvent.click(button("Delete message"));
  await userEvent.click(button("Reopen message"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(mocks.remove).toHaveBeenCalledOnce();
  expect(mocks.setClosed).not.toHaveBeenCalled();
});

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const reopened = { ok: true, version: 3, closed: false, changed: true };

it("shows the Eastern date when a message can be deleted automatically", () => {
  const { rerender } = render(
    <ReaderMessageView
      message={{ ...message, createdAt: "2026-11-30T03:00:00+00:00" }}
      canDelete={false}
    />,
  );
  const shown = () =>
    screen.getByText("Deleted automatically").nextElementSibling;
  expect(shown()).toHaveTextContent("On or soon after Nov 29, 2027");
  rerender(
    <ReaderMessageView
      message={{ ...message, closedAt: "2026-12-01T17:00:00+00:00" }}
      canDelete={false}
    />,
  );
  expect(shown()).toHaveTextContent("On or soon after Mar 1, 2027");
});

it.each([
  ["already past", daysAgo(400), /next daily cleanup/],
  [
    "earlier than the current one",
    daysAgo(330),
    /deleted sooner: on or soon after/,
  ],
])(
  "warns before reopening when the new deletion date is %s",
  async (_label, createdAt, warning) => {
    mocks.setClosed.mockResolvedValue(reopened);
    render(
      <ReaderMessageView
        message={{ ...message, createdAt, closedAt: daysAgo(1) }}
        canDelete={false}
      />,
    );
    await userEvent.click(button("Reopen message"));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(warning);
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Keep closed" }),
    );
    expect(mocks.setClosed).not.toHaveBeenCalled();
    expect(button("Reopen message")).toHaveFocus();

    await userEvent.click(button("Reopen message"));
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Reopen message",
      }),
    );
    expect(await screen.findByText("Message reopened.")).toBeVisible();
    expect(mocks.setClosed).toHaveBeenCalledExactlyOnceWith({
      id: message.id,
      expectedVersion: 2,
      closed: false,
    });
  },
);

it("reopens without a warning when the message would be kept longer", async () => {
  mocks.setClosed.mockResolvedValue(reopened);
  render(
    <ReaderMessageView
      message={{ ...message, createdAt: daysAgo(30), closedAt: daysAgo(1) }}
      canDelete={false}
    />,
  );
  await userEvent.click(button("Reopen message"));
  expect(await screen.findByText("Message reopened.")).toBeVisible();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});
