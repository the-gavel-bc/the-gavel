import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { SiteInformationPage } from "./site-information";
const information = {
  mission:
    "First line\nNext line\n\nSecond paragraph <script>alert(1)</script>",
  submissionInstructions: "Send your letter.\n\nInclude your name.",
  contactEmail: "desk?letters@bc.edu",
  instagramUrl: "https://www.instagram.com/thegavel/",
  spotifyUrl: null,
  linkedinUrl: null,
  facebookUrl: null,
};
it("renders mission as escaped paragraphs and preserves single line breaks", () => {
  render(<SiteInformationPage page="about" information={information} />);
  const section = screen.getByRole("region", { name: "Our mission" });
  expect(section.querySelectorAll("p")).toHaveLength(2);
  expect(section.querySelector("p")?.textContent).toBe("First line\nNext line");
  expect(section.querySelector("script")).toBeNull();
  expect(section.textContent).toContain("<script>alert(1)</script>");
  expect(screen.queryByText(/Send your letter/)).toBeNull();
});
it("shows the live letters page: banner title, illustration, heading and instructions only", () => {
  render(<SiteInformationPage page="submission" information={information} />);
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
    "How to Submit",
  );
  expect(
    screen.getByRole("heading", {
      level: 2,
      name: "How to Submit to The Gavel’s Letter to the Editor",
    }),
  ).toBeVisible();
  expect(
    screen.getByRole("img", { name: /Dear @BCgavel/ }),
  ).toBeInTheDocument();
  expect(screen.getByText("Include your name.")).toBeVisible();
  // Contact links live in the footer; the live letters page has none here.
  expect(screen.queryByRole("region", { name: "Stay Connected" })).toBeNull();
  expect(screen.queryByRole("form")).toBeNull();
});
it.each(["about", "submission"] as const)(
  "keeps unset %s content honest without demo history/contact",
  (page) => {
    render(
      <SiteInformationPage
        page={page}
        information={{
          mission: null,
          submissionInstructions: null,
          contactEmail: null,
          instagramUrl: null,
          spotifyUrl: null,
          linkedinUrl: null,
          facebookUrl: null,
        }}
      />,
    );
    // The form introduces itself, so How to Submit needs no placeholder.
    expect(screen.queryAllByText(/not available yet/)).toHaveLength(
      page === "about" ? 1 : 0,
    );
    expect(screen.queryByRole("region", { name: "Stay Connected" })).toBeNull();
    expect(
      screen.queryByText(/2009|bcgavel@gmail.com|Staff|History/),
    ).toBeNull();
  },
);
it("distinguishes unavailable service from unprovided copy and offers native retry", () => {
  render(<SiteInformationPage page="submission" information={null} />);
  expect(
    screen.getByRole("heading", {
      name: "Information temporarily unavailable",
    }),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute(
    "href",
    "/letters/how-to-submit",
  );
  expect(screen.queryByText(/not available yet/)).toBeNull();
});
it("retains long Unicode copy without truncation", () => {
  const mission = "😀".repeat(5000);
  render(
    <SiteInformationPage
      page="about"
      information={{ ...information, mission }}
    />,
  );
  expect(screen.getByText(mission).textContent).toBe(mission);
});
it("groups email with the configured homepage social links on About", () => {
  const spotifyUrl = "https://open.spotify.com/show/123";
  const facebookUrl = "https://www.facebook.com/thegavel/";
  const { rerender } = render(
    <SiteInformationPage
      page="about"
      information={{ ...information, spotifyUrl, facebookUrl }}
    />,
  );
  const contact = within(
    screen.getByRole("region", { name: "Stay Connected" }),
  );
  expect(
    contact.getByRole("link", { name: "desk?letters@bc.edu" }),
  ).toHaveAttribute("href", "mailto:desk%3Fletters@bc.edu");
  expect(contact.getByRole("link", { name: "Instagram" })).toHaveAttribute(
    "href",
    information.instagramUrl,
  );
  expect(contact.getByRole("link", { name: "Spotify" })).toHaveAttribute(
    "href",
    spotifyUrl,
  );
  expect(contact.getByRole("link", { name: "Facebook" })).toHaveAttribute(
    "href",
    facebookUrl,
  );
  expect(contact.queryByRole("link", { name: "LinkedIn" })).toBeNull();
  rerender(
    <SiteInformationPage
      page="about"
      information={{ ...information, spotifyUrl, facebookUrl: null }}
    />,
  );
  expect(contact.queryByRole("link", { name: "Facebook" })).toBeNull();
  expect(contact.getByRole("link", { name: "Spotify" })).toBeVisible();
});

it("renders the configured About image with its alt text", () => {
  const { rerender } = render(
    <SiteInformationPage
      page="about"
      information={information}
      aboutImage={{
        alt: "The newsroom",
        url: "/api/public/site/about-image?v=1",
      }}
    />,
  );
  expect(screen.getByRole("img", { name: "The newsroom" })).toHaveAttribute(
    "src",
    "/api/public/site/about-image?v=1",
  );
  rerender(<SiteInformationPage page="about" information={information} />);
  expect(screen.queryByRole("img")).toBeNull();
});
