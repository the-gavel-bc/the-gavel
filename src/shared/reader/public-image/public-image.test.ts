import { expect, it } from "vitest";
import {
  isVersionOnlyQuery,
  parsePublicImageQuery,
  parsePublicImageWidth,
  publicImageSrcSet,
} from "./public-image";

it("accepts only the listed widths", () => {
  expect(parsePublicImageWidth(null)).toBeNull();
  expect(parsePublicImageWidth("960")).toBe(960);
  for (const value of ["123", "0960", "960px", "", "-1"])
    expect(parsePublicImageWidth(value)).toBe("invalid");
});

it("accepts a bare URL or exactly one allowed w, nothing else", () => {
  const q = (query: string) =>
    parsePublicImageQuery(new URLSearchParams(query));
  expect(q("")).toBeNull();
  expect(q("w=480")).toBe(480);
  for (const bad of ["w=480&x=1", "x=1", "w=480&w=960", "w=", "w=123", "v=1"])
    expect(q(bad)).toBe("invalid");
});

it("lists smaller widths plus the original for public images only", () => {
  const src = "/api/public/articles/a/media/b";
  expect(publicImageSrcSet(src, 2400)).toBe(
    `${src}?w=480 480w, ${src}?w=960 960w, ${src}?w=1600 1600w, ${src} 2400w`,
  );
  expect(publicImageSrcSet(src, 900)).toBe(`${src}?w=480 480w, ${src} 900w`);
  expect(publicImageSrcSet(src, 400)).toBeUndefined();
  expect(publicImageSrcSet(src)).toBeUndefined();
  expect(publicImageSrcSet("/api/articles/a/media/b", 2400)).toBeUndefined();
});

it("accepts a bare URL or exactly one digits-only v, nothing else", () => {
  const q = (query: string) => isVersionOnlyQuery(new URLSearchParams(query));
  expect(q("")).toBe(true);
  expect(q("v=1764288000000")).toBe(true);
  for (const bad of [
    "v=",
    "v=abc",
    "v=-1",
    "v=1&v=2",
    "v=1&x=1",
    "x=1",
    "w=480",
  ])
    expect(q(bad)).toBe(false);
});
