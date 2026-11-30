import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DashboardNav, NavCount, isActive } from "./dashboard-nav";

const pathname = vi.hoisted(() => ({ value: "/dashboard" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));

describe("DashboardNav", () => {
  it("marks only the current page and hides admin links from authors", () => {
    pathname.value = "/dashboard";
    render(<DashboardNav isAdmin={false} />);
    expect(screen.getByRole("link", { name: "My articles" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Profile" })).not.toHaveAttribute(
      "aria-current",
    );
    expect(
      screen.queryByRole("link", { name: "Site information" }),
    ).not.toBeInTheDocument();
  });

  it("lists every admin page and marks nested routes active", () => {
    pathname.value = "/dashboard/admin/articles/abc";
    render(<DashboardNav isAdmin />);
    expect(screen.getByRole("link", { name: "All articles" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    for (const name of [
      "Article activity",
      "Homepage",
      "Memberships",
      "Taxonomy",
      "Site information",
      "Media cleanup",
    ])
      expect(screen.getByRole("link", { name })).toBeVisible();
    expect(
      screen.getByRole("link", { name: "My articles" }),
    ).not.toHaveAttribute("aria-current");
  });

  it("exposes the two groups as named lists", () => {
    pathname.value = "/dashboard";
    render(<DashboardNav isAdmin />);
    expect(screen.getAllByRole("list")).toHaveLength(2);
    expect(screen.getByRole("list", { name: "Workspace" })).toBeVisible();
    expect(screen.getByRole("list", { name: "Admin" })).toBeVisible();
  });

  // Without the page styles here, the space before the count is dropped; the
  // inbox browser test checks the exact name.
  it("shows the inbox and its open count to reviewers only", () => {
    pathname.value = "/dashboard/inbox/abc";
    const { rerender } = render(
      <DashboardNav isAdmin={false} inboxCount={<NavCount count={3} />} />,
    );
    expect(screen.queryByRole("link", { name: /Reader inbox/ })).toBeNull();
    rerender(
      <DashboardNav
        isAdmin={false}
        canReview
        inboxCount={<NavCount count={3} />}
      />,
    );
    expect(
      screen.getByRole("link", { name: /^Reader inbox ?\(3 open\)$/ }),
    ).toHaveAttribute("aria-current", "page");
    rerender(<DashboardNav isAdmin inboxCount={<NavCount count={120} />} />);
    expect(
      screen.getByRole("link", { name: /^Reader inbox ?\(99\+ open\)$/ }),
    ).toBeVisible();
  });

  it("does not treat sibling prefixes as active", () => {
    expect(
      isActive("/dashboard/admin/members-old", {
        href: "/dashboard/admin/members",
        label: "",
      }),
    ).toBe(false);
  });
});
