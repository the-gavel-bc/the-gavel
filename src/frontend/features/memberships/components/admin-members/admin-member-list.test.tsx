import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
vi.mock("@/backend/memberships/member-command/member-actions", () => ({
  manageMembershipAction: vi.fn(),
}));
vi.mock("@/backend/memberships/invitation-command/invitation-actions", () => ({
  manageInvitationAction: vi.fn(),
}));
vi.mock("@/backend/profiles/author-page/author-page-actions", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
import { AdminMemberList } from "./admin-member-list";

const summary = {
  administrators: 3,
  editors: 0,
  authors: 97,
  invited: 5,
  inactive: 2,
};
const person = {
  key: "90000000-0000-0000-0000-000000000005",
  userId: null,
  invitationId: "90000000-0000-0000-0000-000000000005",
  email: "new@bc.edu",
  displayName: null,
  role: "author" as const,
  state: "invited" as const,
  version: 1,
  eligible: true,
};

it("starts on the All pill with counts and links a name to that person's activity", () => {
  render(
    <AdminMemberList
      filters={{ state: "all", role: null, search: "" }}
      summary={summary}
      currentUserId="90000000-0000-0000-0000-000000000004"
      page={{ items: [person], page: 1, hasNext: true }}
    />,
  );
  const pills = screen.getByRole("navigation", { name: "Filter people" });
  const all = within(pills).getByRole("link", { name: /^All/ });
  expect(all).toHaveAttribute("aria-current", "page");
  expect(all).toHaveTextContent("107");
  expect(
    within(pills).getByRole("link", { name: /Administrators/ }),
  ).toHaveAttribute(
    "href",
    "/dashboard/admin/members?state=active&role=administrator",
  );
  expect(
    screen.getByRole("searchbox", { name: "Search people" }),
  ).toBeVisible();
  expect(screen.getByText("Add people")).toBeVisible();
  expect(screen.getByRole("link", { name: "new@bc.edu" })).toHaveAttribute(
    "href",
    `/dashboard/admin/members/audit?user=${person.key}`,
  );
  expect(
    screen.getByText("Not signed in yet", { selector: "span" }),
  ).toBeVisible();
  expect(screen.getByLabelText("Role for new@bc.edu")).toHaveValue("author");
  expect(
    screen.getByText("Author page and credits", { selector: "summary" }),
  ).toBeVisible();
  expect(screen.queryByText("Membership activity")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute(
    "href",
    "/dashboard/admin/members?page=2",
  );
  expect(screen.queryByRole("link", { name: "Back" })).not.toBeInTheDocument();
});

it("marks the active pill and keeps the search in every pill", () => {
  render(
    <AdminMemberList
      filters={{ state: "invited", role: null, search: "new" }}
      summary={summary}
      currentUserId="x"
      page={{ items: [person], page: 1, hasNext: false }}
    />,
  );
  const pills = screen.getByRole("navigation", { name: "Filter people" });
  expect(
    within(pills).getByRole("link", { name: /Not signed in yet/ }),
  ).toHaveAttribute("aria-current", "page");
  expect(within(pills).getByRole("link", { name: /^All/ })).toHaveAttribute(
    "href",
    "/dashboard/admin/members?q=new",
  );
});

it("says so when nobody matches", () => {
  render(
    <AdminMemberList
      filters={{ state: "all", role: null, search: "zz" }}
      summary={summary}
      currentUserId="x"
      page={{ items: [], page: 1, hasNext: false }}
    />,
  );
  expect(screen.getByText("No one matches this filter.")).toBeVisible();
});

it("goes back and forward without losing the filters and search", () => {
  const list = (page: number, hasNext: boolean) => (
    <AdminMemberList
      filters={{ state: "active", role: "author", search: "jane" }}
      summary={summary}
      currentUserId="x"
      page={{ items: [person], page, hasNext }}
    />
  );
  const base = "/dashboard/admin/members?state=active&role=author&q=jane";
  const { rerender } = render(list(3, true));
  const pages = within(
    screen.getByRole("navigation", { name: "Membership pages" }),
  );
  expect(pages.getByText("Page 3")).toHaveAttribute("aria-current", "page");
  expect(pages.getByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    `${base}&page=2`,
  );
  expect(pages.getByRole("link", { name: "Next" })).toHaveAttribute(
    "href",
    `${base}&page=4`,
  );
  // The first page has the plain address, and the last page has no Next.
  rerender(list(2, false));
  expect(pages.getByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    base,
  );
  expect(pages.queryByRole("link", { name: "Next" })).not.toBeInTheDocument();
  rerender(list(1, false));
  expect(
    screen.queryByRole("navigation", { name: "Membership pages" }),
  ).not.toBeInTheDocument();
});
