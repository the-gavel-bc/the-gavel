import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  page: vi.fn(),
  list: vi.fn(),
  articles: vi.fn(),
  credit: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/backend/profiles/author-page/author-page-actions", () => ({
  readInvitedPageAction: mocks.read,
  changeInvitedPageAction: mocks.page,
  listAuthorCreditsAction: mocks.list,
  listCreditArticlesAction: mocks.articles,
  changeAuthorCreditAction: mocks.credit,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));
import { AuthorPagePanel } from "./author-page-panel";
import { loadReview } from "./load-review";

const invitationId = "90000000-0000-0000-0000-000000000005";
const userId = "90000000-0000-0000-0000-000000000006";
type Person = Parameters<typeof AuthorPagePanel>[0]["member"];
const invited: Person = {
  invitationId,
  userId: null,
  displayName: "Jane Doe",
  email: "jane@bc.edu",
  state: "invited",
  version: 3,
};
const member: Person = {
  ...invited,
  invitationId: null,
  userId,
  state: "active",
};
const noPage = {
  ok: true,
  version: 3,
  displayName: "Jane Doe",
  slug: null,
  hasFormerPage: false,
};
const withPage = { ...noPage, version: 4, slug: "jane-doe" };
const credit = { id: "c1", displayName: "J. Doe", articleCount: 2 };
const v1 = "a".repeat(64);
const v2 = "b".repeat(64);
const article = (id: string) => ({
  id,
  title: `Story ${id}`,
  status: "published",
  roles: ["writer"],
});
const articles = (
  version: string,
  ids: string[],
  total = ids.length,
  hasMore = false,
) => ({
  ok: true,
  displayName: "J. Doe",
  version,
  total,
  hasMore,
  items: ids.map(article),
});
const listing = (items: unknown[], hasMore = false) => ({
  ok: true,
  hasMore,
  items,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.read.mockResolvedValue(noPage);
  mocks.list.mockImplementation(async ({ view }) =>
    listing(view === "suggested" ? [credit] : []),
  );
  mocks.articles.mockResolvedValue(articles(v1, ["1", "2"]));
});

async function open(person: Person = invited) {
  const user = userEvent.setup();
  render(<AuthorPagePanel member={person} />);
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.list).not.toHaveBeenCalled();
  await user.click(
    screen.getByText("Author page and credits", { selector: "summary" }),
  );
  return user;
}
// Opens the confirmation below the articles.
const startConnecting = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(
    await screen.findByRole("button", { name: "Connect Story 1 and 1 more" }),
  );
const confirmRemoval = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "Remove page",
    }),
  );
const connectButton = () =>
  screen.getByRole("button", { name: "Connect credit" });

it("creates a page only after the administrator says the person was told", async () => {
  mocks.page.mockResolvedValue({ ok: true });
  const user = await open();
  const create = await screen.findByRole("button", {
    name: "Create page",
  });
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(mocks.list).not.toHaveBeenCalled();
  await user.click(create);
  expect(mocks.page).not.toHaveBeenCalled();

  mocks.read.mockResolvedValue(withPage);
  await user.click(screen.getByRole("checkbox", { name: /I told Jane Doe/ }));
  await user.click(create);
  expect(mocks.page).toHaveBeenCalledWith({
    kind: "create",
    invitationId,
    expectedVersion: 3,
    requestId: expect.any(String),
    personInformed: true,
    reuse: false,
  });
  expect(
    await screen.findByText("Jane Doe now has a public author page."),
  ).toHaveFocus();
  expect(
    await screen.findByRole("link", { name: /View author page/ }),
  ).toHaveAttribute("href", "/authors/jane-doe");
  expect(mocks.refresh).toHaveBeenCalledOnce();
  // A later failure replaces this message.
  mocks.page.mockResolvedValue({ ok: false, code: "conflict" });
  await user.click(screen.getByRole("button", { name: "Remove page" }));
  await confirmRemoval(user);
  expect(await screen.findByRole("alert")).toHaveTextContent("Reload");
  expect(screen.queryByText(/now has a public/)).not.toBeInTheDocument();
  // Invited people's credits are looked up by their invitation.
  expect(mocks.list).toHaveBeenCalledWith(
    expect.objectContaining({ personId: invitationId, view: "suggested" }),
  );
});

it("reuses an earlier page only when chosen, and explains a missing name", async () => {
  mocks.read.mockResolvedValue({ ...noPage, hasFormerPage: true });
  mocks.page.mockResolvedValue({ ok: false, code: "name_required" });
  const user = await open();
  const reuse = await screen.findByRole("checkbox", { name: /earlier page/ });
  expect(reuse).not.toBeChecked();
  await user.click(screen.getByRole("checkbox", { name: /I told/ }));
  await user.click(reuse);
  await user.click(screen.getByRole("button", { name: "Create page" }));
  expect(mocks.page).toHaveBeenCalledWith(
    expect.objectContaining({ reuse: true }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Add this person's name first",
  );
  await user.click(screen.getByRole("button", { name: "Reload" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(
    screen.getByText("Author page and credits", { selector: "summary" }),
  ).toHaveFocus();
  // A reload clears both choices.
  for (const box of await screen.findAllByRole("checkbox"))
    expect(box).not.toBeChecked();
});

it("removes a page only after a warning about its credits", async () => {
  mocks.read.mockResolvedValue(withPage);
  mocks.page.mockResolvedValue({ ok: true });
  const user = await open();
  const remove = await screen.findByRole("button", {
    name: "Remove page",
  });
  await user.click(remove);
  const dialog = screen.getByRole("alertdialog");
  expect(dialog).toHaveTextContent("its credits will be disconnected");
  await user.click(within(dialog).getByRole("button", { name: "Keep page" }));
  expect(mocks.page).not.toHaveBeenCalled();
  await user.click(remove);
  await confirmRemoval(user);
  await waitFor(() =>
    expect(mocks.page).toHaveBeenCalledWith({
      kind: "remove",
      invitationId,
      expectedVersion: 4,
      requestId: expect.any(String),
    }),
  );
});

it("uses the new version after the person's role changes above the panel", async () => {
  mocks.read.mockResolvedValue(withPage);
  mocks.page.mockResolvedValue({ ok: true });
  const user = userEvent.setup();
  const { rerender } = render(<AuthorPagePanel member={invited} />);
  await user.click(
    screen.getByText("Author page and credits", { selector: "summary" }),
  );
  await screen.findByRole("button", { name: "Remove page" });
  mocks.read.mockResolvedValue({ ...withPage, version: 5 });
  rerender(<AuthorPagePanel member={{ ...invited, version: 5 }} />);
  await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(2));
  await user.click(screen.getByRole("button", { name: "Remove page" }));
  await confirmRemoval(user);
  await waitFor(() =>
    expect(mocks.page).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "remove", expectedVersion: 5 }),
    ),
  );
});

it("connects only after every article is loaded and confirmed, with the erasure warning", async () => {
  mocks.credit.mockResolvedValue({ ok: true });
  let finish: (value: unknown) => void = () => {};
  mocks.articles
    .mockResolvedValueOnce(articles(v1, ["1"], 2, true))
    .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  const user = await open(member);
  expect(mocks.read).not.toHaveBeenCalled();
  await waitFor(() => expect(mocks.articles).toHaveBeenCalledTimes(2));
  expect(
    screen.queryByRole("button", { name: /^Connect/ }),
  ).not.toBeInTheDocument();
  finish(articles(v1, ["2"], 2));
  await screen.findByText(/These 2 articles share one credit/);
  expect(mocks.articles).toHaveBeenLastCalledWith({
    creditId: "c1",
    afterId: "1",
  });
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  await startConnecting(user);
  expect(
    screen.getByRole("checkbox", { name: /all 2 articles.*Jane Doe/ }),
  ).toHaveFocus();
  expect(screen.getByText("permanently erased")).toBeVisible();
  expect(screen.getByRole("link", { name: /Story 2/ })).toHaveAttribute(
    "href",
    "/dashboard/articles/2",
  );
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  await user.click(connectButton());
  expect(mocks.credit).not.toHaveBeenCalled();
  await user.click(screen.getByRole("checkbox"));
  await user.click(connectButton());
  expect(mocks.credit).toHaveBeenCalledWith({
    kind: "connect",
    personId: userId,
    creditId: "c1",
    expectedVersion: v1,
    requestId: expect.any(String),
  });
  expect(
    await screen.findByText("“J. Doe” now links to Jane Doe’s page."),
  ).toHaveFocus();
});

it("locks everything after an unknown result until that exact request is retried", async () => {
  mocks.credit
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ ok: false, code: "unavailable" })
    .mockResolvedValueOnce({ ok: false, code: "conflict" });
  const user = await open(member);
  await startConnecting(user);
  await user.click(screen.getByRole("checkbox"));
  await user.click(connectButton());
  const retry = await screen.findByRole("button", {
    name: "Retry the same request",
  });
  expect(connectButton()).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByRole("checkbox")).toBeDisabled();
  const calls = mocks.articles.mock.calls.length;
  for (const name of ["Connect credit", "Cancel"])
    await user.click(screen.getByRole("button", { name }));
  expect(mocks.articles).toHaveBeenCalledTimes(calls);
  expect(connectButton()).toBeVisible();
  expect(mocks.credit).toHaveBeenCalledOnce();

  await user.click(retry);
  expect(retry).toBeVisible();
  expect(retry).toHaveFocus();
  await user.click(retry);
  expect(await screen.findByRole("alert")).toHaveTextContent("review it again");
  expect(mocks.credit).toHaveBeenCalledTimes(3);
  const [first, second, third] = mocks.credit.mock.calls.map(([c]) => c);
  expect(second).toEqual(first);
  expect(third).toEqual(first);
  expect(screen.getByRole("button", { name: "Reload" })).toHaveFocus();
  expect(connectButton()).not.toHaveAttribute("aria-disabled");
});

it("keeps the retry button when the page details fail to reload", async () => {
  mocks.page.mockResolvedValue({ ok: false, code: "unavailable" });
  const user = userEvent.setup();
  const { rerender } = render(<AuthorPagePanel member={invited} />);
  await user.click(
    screen.getByText("Author page and credits", { selector: "summary" }),
  );
  await user.click(await screen.findByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: "Create page" }));
  await screen.findByRole("button", { name: "Retry the same request" });
  mocks.read.mockRejectedValue(new Error("offline"));
  rerender(<AuthorPagePanel member={{ ...invited, version: 4 }} />);
  await user.click(
    await screen.findByRole("button", { name: "Reload author page" }),
  );
  expect(
    screen.getByRole("button", { name: "Retry the same request" }),
  ).toBeVisible();
});

it("lists articles without a search, and confirms one credit at a time", async () => {
  mocks.list.mockImplementation(async ({ view }) =>
    listing(
      view === "suggested"
        ? [
            credit,
            { ...credit, id: "c2", articleCount: 1 },
            { ...credit, id: "unused", articleCount: 0 },
          ]
        : [],
    ),
  );
  mocks.articles.mockImplementation(async ({ creditId }) =>
    articles(v1, creditId === "c1" ? ["1", "2"] : ["3"]),
  );
  const user = await open(member);
  for (const story of ["Story 1", "Story 2", "Story 3"])
    expect(
      await screen.findByRole("link", { name: new RegExp(story) }),
    ).toBeVisible();
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  expect(mocks.articles).not.toHaveBeenCalledWith(
    expect.objectContaining({ creditId: "unused" }),
  );
  expect(screen.getByText(/Missing an article/)).toBeVisible();

  await startConnecting(user);
  await user.click(screen.getByRole("checkbox"));
  // Opening another credit closes the first. Nothing carries over.
  await user.click(screen.getByRole("button", { name: "Connect Story 3" }));
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  expect(
    screen.getByRole("checkbox", { name: /I checked this article/ }),
  ).not.toBeChecked();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("button", { name: "Connect Story 3" })).toHaveFocus();
  await startConnecting(user);
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(mocks.credit).not.toHaveBeenCalled();
});

it("offers no connection when a credit's full list fails, until it loads", async () => {
  mocks.articles.mockResolvedValueOnce({ ok: false, code: "unavailable" });
  const user = await open(member);
  const reload = await screen.findByRole("button", { name: "Reload articles" });
  expect(
    screen.queryByRole("button", { name: /^Connect/ }),
  ).not.toBeInTheDocument();
  await user.click(reload);
  await startConnecting(user);
  expect(connectButton()).toHaveAttribute("aria-disabled", "true");
});

it("lets inactive members be checked and disconnected, but not connected", async () => {
  mocks.list.mockResolvedValue(listing([credit]));
  mocks.credit.mockResolvedValue({ ok: true });
  const user = await open({ ...member, state: "inactive" });
  await screen.findByRole("link", { name: /Story 1/ });
  expect(screen.getByText("Credited as “J. Doe”")).toBeVisible();
  expect(mocks.list).toHaveBeenCalledTimes(1);
  expect(mocks.list).toHaveBeenCalledWith(
    expect.objectContaining({ view: "connected" }),
  );
  expect(screen.queryByText(/Missing an article/)).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /^Connect/ }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /^Disconnect J. Doe/ }));
  const dialog = screen.getByRole("alertdialog");
  expect(dialog).toHaveTextContent("plain text on 2 articles");
  await user.click(within(dialog).getByRole("button", { name: "Disconnect" }));
  expect(await screen.findByText("“J. Doe” is disconnected.")).toHaveFocus();
});

it("ignores a slow older page and appends further pages in order", async () => {
  const slow: { finish: (value: unknown) => void } = { finish: () => {} };
  mocks.articles.mockImplementation(async ({ creditId }) =>
    articles(v1, [creditId]),
  );
  let first = true;
  mocks.list.mockImplementation(({ view, after }) => {
    if (view !== "suggested") return Promise.resolve(listing([]));
    if (first) {
      first = false;
      return new Promise((resolve) => (slow.finish = resolve));
    }
    return Promise.resolve(
      after
        ? listing([{ ...credit, id: "n2" }])
        : listing([{ ...credit, id: "n1" }], true),
    );
  });
  const user = userEvent.setup();
  const { rerender } = render(<AuthorPagePanel member={member} />);
  await user.click(
    screen.getByText("Author page and credits", { selector: "summary" }),
  );
  // Someone else's lists replace the first ones while they load.
  const other = "90000000-0000-0000-0000-000000000007";
  rerender(<AuthorPagePanel member={{ ...member, userId: other }} />);
  await screen.findByRole("link", { name: /Story n1/ });
  slow.finish(listing([{ ...credit, id: "stale" }]));
  await user.click(screen.getByRole("button", { name: /^Show more/ }));
  await screen.findByRole("link", { name: /Story n2/ });
  expect(screen.getByRole("link", { name: /Story n1/ })).toBeVisible();
  expect(screen.queryByText(/stale/)).not.toBeInTheDocument();
  expect(mocks.list).toHaveBeenLastCalledWith({
    personId: other,
    view: "suggested",
    after: { name: "J. Doe", id: "n1" },
  });
  expect(
    screen.getByRole("heading", { name: "One-off credits" }),
  ).toHaveFocus();
});

it("starts a review again when the credit changes part way through", async () => {
  mocks.articles
    .mockReset()
    .mockResolvedValueOnce(articles(v1, ["1"], 2, true))
    .mockResolvedValueOnce(articles(v2, ["9"], 2))
    .mockResolvedValueOnce(articles(v2, ["1"], 2, true))
    .mockResolvedValueOnce(articles(v2, ["9"], 2));
  const result = await loadReview("c1");
  expect(result?.version).toBe(v2);
  expect(result?.articles.map(({ id }) => id)).toEqual(["1", "9"]);
});

it("never offers a partial review", async () => {
  // Fewer articles than the total, every time.
  mocks.articles.mockReset().mockResolvedValue(articles(v1, ["1"], 2));
  expect(await loadReview("c1")).toBeNull();
  expect(mocks.articles).toHaveBeenCalledTimes(3);
  mocks.articles
    .mockReset()
    .mockResolvedValue({ ok: false, code: "forbidden" });
  expect(await loadReview("c1")).toBeNull();
});
