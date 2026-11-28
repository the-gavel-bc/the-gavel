import { describe, expect, it } from "vitest";
import { decodeCursorEnvelope } from "./cursor-envelope";

const enc = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

describe("decodeCursorEnvelope", () => {
  it("returns the object for a canonical envelope", () => {
    expect(decodeCursorEnvelope(enc({ version: 1, id: "x" }), 512)).toEqual({
      version: 1,
      id: "x",
    });
  });
  it("rejects non-base64url, non-canonical, non-object and oversize input", () => {
    expect(decodeCursorEnvelope("not base64!", 512)).toBeNull();
    expect(decodeCursorEnvelope("", 512)).toBeNull();
    expect(decodeCursorEnvelope(42, 512)).toBeNull();
    // Trailing bits differ, so re-encoding does not round-trip.
    expect(decodeCursorEnvelope(`${enc({ a: 1 })}A`, 512)).toBeNull();
    expect(decodeCursorEnvelope(enc([1]), 512)).toBeNull();
    expect(decodeCursorEnvelope(enc(null), 512)).toBeNull();
    expect(decodeCursorEnvelope(enc("text"), 512)).toBeNull();
    const valid = enc({ a: 1 });
    expect(decodeCursorEnvelope(valid, valid.length - 1)).toBeNull();
    expect(decodeCursorEnvelope(valid, valid.length)).not.toBeNull();
  });
});
