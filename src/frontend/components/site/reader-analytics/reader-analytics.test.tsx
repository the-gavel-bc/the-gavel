import { render } from "@testing-library/react";
import { Analytics } from "@vercel/analytics/next";
import { usePathname } from "next/navigation";
import { beforeEach, expect, it, vi } from "vitest";
import { ReaderAnalytics } from "./reader-analytics";

vi.mock("@vercel/analytics/next", () => ({ Analytics: vi.fn(() => null) }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn() }));

const analytics = vi.mocked(Analytics);
const origin = "https://example.com";

beforeEach(() => vi.clearAllMocks());

it.each([
  "/dashboard",
  "/dashboard/articles/draft-id/preview",
  "/sign-in",
  "/access-pending",
  "/auth/callback",
])("skips analytics on %s even after a public visit", (pathname) => {
  vi.mocked(usePathname).mockReturnValue(pathname);
  const { rerender } = render(<ReaderAnalytics />);
  expect(analytics).not.toHaveBeenCalled();

  vi.mocked(usePathname).mockReturnValue("/");
  rerender(<ReaderAnalytics />);
  const beforeSend = analytics.mock.lastCall?.[0].beforeSend;
  expect(
    beforeSend?.({ type: "pageview", url: `${origin}${pathname}` }),
  ).toBeNull();
});

it("keeps the public path and removes the query and fragment from page views", () => {
  vi.mocked(usePathname).mockReturnValue("/search");
  render(<ReaderAnalytics />);
  const beforeSend = analytics.mock.lastCall?.[0].beforeSend;
  expect(
    beforeSend?.({
      type: "pageview",
      url: `${origin}/search?q=campus#results`,
    }),
  ).toEqual({ type: "pageview", url: `${origin}/search` });
});
