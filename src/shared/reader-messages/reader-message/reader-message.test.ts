import { expect, it } from "vitest";
import {
  parseReaderMessageDeletionResult,
  parseReaderMessageStateResult,
  readerMessageDeletesAt,
  readerMessageDeletionCommandSchema,
  readerMessageStateCommandSchema,
} from "./reader-message";

const id = "97000000-0000-4000-8000-000000000001";
const unavailable = { ok: false, code: "unavailable" };

it("accepts exact commands and rejects bad or extra fields", () => {
  const command = { id, expectedVersion: 2, closed: true };
  expect(readerMessageStateCommandSchema.safeParse(command).success).toBe(true);
  for (const bad of [
    { ...command, id: "nope" },
    { ...command, expectedVersion: 0 },
    { ...command, expectedVersion: 1.5 },
    { ...command, closed: "true" },
    { ...command, actor: id },
  ])
    expect(readerMessageStateCommandSchema.safeParse(bad).success).toBe(false);
  expect(
    readerMessageDeletionCommandSchema.safeParse({ id, expectedVersion: 1 })
      .success,
  ).toBe(true);
  expect(readerMessageDeletionCommandSchema.safeParse(command).success).toBe(
    false,
  );
});

it("treats an unexpected or mismatched reply as unknown", () => {
  const saved = { ok: true, version: 3, closed: true, changed: true };
  expect(parseReaderMessageStateResult(saved, true)).toEqual(saved);
  expect(parseReaderMessageStateResult(saved, false)).toEqual(unavailable);
  expect(
    parseReaderMessageStateResult({ ok: false, code: "conflict" }, true),
  ).toEqual({ ok: false, code: "conflict" });
  for (const bad of [null, {}, { ok: true }, { ok: false, code: "secret" }])
    expect(parseReaderMessageStateResult(bad, true)).toEqual(unavailable);
  expect(parseReaderMessageDeletionResult({ ok: true })).toEqual({ ok: true });
  expect(
    parseReaderMessageDeletionResult({ ok: true, email: "a@example.com" }),
  ).toEqual(unavailable);
});

it("counts 365 days from arrival, or 90 from closing, across clock changes", () => {
  const at = (created: string, closed: string | null) =>
    readerMessageDeletesAt(created, closed).toISOString();
  const created = "2026-10-15T03:30:00+00:00";
  expect(at(created, null)).toBe("2027-10-15T03:30:00.000Z");
  // Closing decides the date, even when a year has passed since arrival.
  expect(at("2025-01-01T00:00:00+00:00", "2026-10-20T03:30:00+00:00")).toBe(
    "2027-01-18T03:30:00.000Z",
  );
});
