import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import ReaderInboxPage from "./page";
import ReaderMessagePage, { metadata } from "./[id]/page";
const mocks = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn() }));
vi.mock("@/backend/reader-messages/reader-inbox/reader-inbox", () => ({
  listReaderMessages: mocks.list,
  getReaderMessage: mocks.get,
}));
vi.mock(
  "@/frontend/features/reader-messages/components/reader-message/reader-message-view",
  () => ({ ReaderMessageView: () => <p>Message view</p> }),
);

const id = "97000000-0000-4000-8000-000000000001";
const open = (params: Record<string, string | string[]> = {}) =>
  ReaderInboxPage({ searchParams: Promise.resolve(params) });
const openMessage = () =>
  ReaderMessagePage({ params: Promise.resolve({ id }) });
beforeEach(() => vi.resetAllMocks());

it("lists messages with their type, sender and a way to the next page", async () => {
  mocks.list.mockResolvedValue({
    items: [
      {
        id,
        kind: "correction",
        senderName: "Reader",
        subject: "A wrong date",
        createdAt: "2026-11-30T17:00:00+00:00",
        closedAt: null,
      },
    ],
    nextCursor: "next",
  });
  render(await open({ state: "closed", deleted: "1" }));
  expect(mocks.list).toHaveBeenCalledWith({ closed: true, cursor: undefined });
  expect(screen.getByRole("status")).toHaveTextContent("Message deleted.");
  expect(screen.getByRole("link", { name: "Closed" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(screen.getByText("Correction request")).toBeVisible();
  expect(screen.getByText("Nov 30, 2026, 12:00 PM ET")).toBeVisible();
  expect(
    screen.getByRole("link", { name: "Read: A wrong date" }),
  ).toHaveAttribute("href", `/dashboard/inbox/${id}`);
  expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute(
    "href",
    "/dashboard/inbox?state=closed&cursor=next",
  );
});

it.each([
  [{}, "There are no open messages."],
  [{ state: "closed" }, "No messages have been closed."],
  [{ cursor: "old" }, "There are no older messages."],
] as const)("explains an empty list %j", async (params, text) => {
  mocks.list.mockResolvedValue({ items: [], nextCursor: null });
  render(await open(params));
  expect(screen.getByText(text)).toBeVisible();
});

it("recovers from failures without details, and keeps redirects", async () => {
  mocks.list.mockRejectedValueOnce(new Error("private SQL"));
  const list = render(await open({ state: "closed", cursor: "bad" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Unable to load");
  expect(screen.getByRole("link")).toHaveAttribute(
    "href",
    "/dashboard/inbox?state=closed",
  );
  expect(document.body).not.toHaveTextContent("private SQL");
  list.unmount();
  mocks.get.mockRejectedValueOnce(new Error("private SQL"));
  render(await openMessage());
  expect(screen.getByRole("alert")).toHaveTextContent("Unable to load");
  const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
    digest: "NEXT_REDIRECT;replace;/dashboard;307;",
  });
  mocks.list.mockRejectedValueOnce(redirect);
  await expect(open()).rejects.toBe(redirect);
});

it("shows one message, gives a real 404, and keeps its subject out of the title", async () => {
  mocks.get.mockResolvedValueOnce({ message: {}, canDelete: false });
  render(await openMessage());
  expect(screen.getByText("Message view")).toBeVisible();
  mocks.get.mockResolvedValueOnce(null);
  await expect(openMessage()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK");
  expect(metadata.title).toBe("Reader message");
});
