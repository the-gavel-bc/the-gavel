import { describe, expect, it } from "vitest";
import {
  isValidContactEmail,
  normalizeSpotifyUrl,
  siteInformationCommandSchema,
} from "./site-information-command";

const valid = {
  requestId: "00000000-0000-4000-8000-000000000001",
  expectedVersion: 1,
  mission: "Independent journalism.\n\nFor our community.",
  contactEmail: "news@example.edu",
  instagramUrl: "https://www.instagram.com/thegavel/",
  spotifyUrl: null,
  linkedinUrl: null,
  facebookUrl: null,
};

describe("site information command", () => {
  it("accepts bounded plain text, approved links, and unset values", () => {
    expect(siteInformationCommandSchema.safeParse(valid).success).toBe(true);
    expect(
      siteInformationCommandSchema.safeParse({
        ...valid,
        mission: null,
        contactEmail: null,
        instagramUrl: null,
        spotifyUrl: null,
        linkedinUrl: null,
        facebookUrl: null,
      }).success,
    ).toBe(true);
  });
  it("rejects extra fields, markup, malformed email, and unsafe URLs", () => {
    for (const value of [
      { ...valid, unknown: "x" },
      { ...valid, mission: "<script>bad</script>" },
      { ...valid, contactEmail: "invalid@" },
      { ...valid, instagramUrl: "javascript:alert(1)" },
      { ...valid, instagramUrl: "https://instagram.com.evil.test/path" },
      { ...valid, submissionInstructions: "no longer editable" },
    ])
      expect(siteInformationCommandSchema.safeParse(value).success).toBe(false);
  });
  it.each([
    "first..last@bc.edu",
    ".desk@bc.edu",
    "desk.@bc.edu",
    "desk@-bc.edu",
    "desk@bc-.edu",
    `${"a".repeat(65)}@bc.edu`,
    `desk@${"a".repeat(64)}.edu`,
  ])("rejects %s, which the public reader would hide", (contactEmail) => {
    expect(isValidContactEmail(contactEmail)).toBe(false);
    expect(
      siteInformationCommandSchema.safeParse({ ...valid, contactEmail })
        .success,
    ).toBe(false);
  });
  it("accepts addresses the public reader shows", () => {
    for (const address of [
      "desk?letters@bc.edu",
      "a.b@news.bc.edu",
      `${"a".repeat(64)}@bc.edu`,
    ])
      expect(isValidContactEmail(address)).toBe(true);
  });
  it.each([
    ["spotifyUrl", "https://open.spotify.com/show/2abc"],
    ["linkedinUrl", "https://www.linkedin.com/company/the-gavel/"],
    ["linkedinUrl", "https://linkedin.com/in/editor"],
    ["facebookUrl", "https://www.facebook.com/bcgavel"],
  ])("accepts an official %s", (field, url) => {
    expect(
      siteInformationCommandSchema.safeParse({ ...valid, [field]: url })
        .success,
    ).toBe(true);
  });
  it.each([
    ["spotifyUrl", "http://open.spotify.com/show/2abc"],
    ["spotifyUrl", "https://spotify.com.evil.test/show"],
    ["linkedinUrl", "https://www.linkedin.com/feed/"],
    ["linkedinUrl", "javascript:alert(1)"],
    ["facebookUrl", "https://facebook.com.evil.test/gavel"],
    ["facebookUrl", "https://www.facebook.com/gavel?x=1"],
  ])("rejects %s %s", (field, url) => {
    expect(
      siteInformationCommandSchema.safeParse({ ...valid, [field]: url })
        .success,
    ).toBe(false);
  });
});

describe("Spotify link cleanup", () => {
  const show = "https://open.spotify.com/show/2abc";
  const embed = "https://open.spotify.com/embed/show/2abc";
  it.each([
    ["a plain link", show],
    ["a share link", `${show}?si=1a2b3c`],
    ["surrounding spaces", `  ${show}\n`],
    ["a language prefix", "https://open.spotify.com/intl-de/show/2abc?si=1"],
    ["an embed link", `${embed}?utm_source=generator&theme=0`],
    [
      "an older podcast embed",
      "https://open.spotify.com/embed-podcast/show/2abc",
    ],
    [
      "embed code",
      `<iframe data-testid="embed-iframe" style="border-radius:12px" src="${embed}?utm_source=generator" width="100%" height="352" frameBorder="0" allowfullscreen="" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>`,
    ],
    ["single quotes", `<iframe src='${embed}'></iframe>`],
    [
      "several lines",
      `<iframe\n  width="100%"\n  src="${embed}"\n>\n</iframe>`,
    ],
  ])("turns %s into the page link", (_name, pasted) => {
    const result = normalizeSpotifyUrl(pasted);
    expect(result).toBe(show);
    expect(
      siteInformationCommandSchema.safeParse({ ...valid, spotifyUrl: result })
        .success,
    ).toBe(true);
  });

  it.each([
    [
      "another site's embed",
      '<iframe src="https://evil.test/embed/show/2abc"></iframe>',
    ],
    ["a lookalike host", "https://open.spotify.com.evil.test/show/2abc"],
    [
      "a misleading sign-in part",
      "https://open.spotify.com@evil.test/show/2abc",
    ],
    ["sign-in details", "https://user:pass@open.spotify.com/show/2abc"],
    ["another port", "https://open.spotify.com:8443/show/2abc"],
    ["plain HTTP", "http://open.spotify.com/show/2abc"],
    ["a script link", "javascript:alert(1)//open.spotify.com/show/2abc"],
    ["a script embed", '<iframe src="javascript:alert(1)"></iframe>'],
    ["only a lazy-load source", `<iframe data-src="${embed}"></iframe>`],
    [
      "code after the embed",
      `<iframe src="${embed}"></iframe><script>alert(1)</script>`,
    ],
    [
      "code before the embed",
      `<script>alert(1)</script><iframe src="${embed}"></iframe>`,
    ],
    [
      "encoded markup in the path",
      "https://open.spotify.com/show/%3Cscript%3E",
    ],
    ["the Spotify home page", "https://open.spotify.com/"],
    ["a short link, which hides its target", "https://spotify.link/abc"],
  ])("still refuses %s", (_name, pasted) => {
    expect(
      siteInformationCommandSchema.safeParse({
        ...valid,
        spotifyUrl: normalizeSpotifyUrl(pasted),
      }).success,
    ).toBe(false);
  });

  it("handles a very long paste quickly", () => {
    const started = performance.now();
    normalizeSpotifyUrl(`<iframe ${"a ".repeat(1000)}`);
    expect(performance.now() - started).toBeLessThan(200);
  });
});
