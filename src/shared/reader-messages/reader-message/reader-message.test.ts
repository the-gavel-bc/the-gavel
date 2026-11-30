import { expect, it } from "vitest";
import {
  parseReaderMessageDeletionResult,
  parseReaderMessageStateResult,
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
