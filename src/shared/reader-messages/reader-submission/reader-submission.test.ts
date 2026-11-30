import { expect, it } from "vitest";
import {
  checkReaderSubmission,
  parseReaderSubmissionResult,
  readReaderSubmission,
} from "./reader-submission";

const valid = {
  kind: "letter",
  name: "Renée O’Neil",
  email: "desk+letters@bc.edu",
  subject: "Subject",
  body: "Line one.\n\n\tLine <b>two</b>. 👩‍💻",
};
const errors = (change: Partial<typeof valid>) => {
  const result = checkReaderSubmission({ ...valid, ...change });
  return result.ok ? {} : result.errors;
};

it("accepts ordinary text and cleans edges and line endings as SQL expects", () => {
  expect(checkReaderSubmission(valid)).toEqual({ ok: true, message: valid });
  expect(
    checkReaderSubmission({
      ...valid,
      name: " \u00a0Reader\u3000",
      email: " reader@example.com\n",
      body: "\r\nOne\r\nTwo\rThree\r\n",
    }),
  ).toMatchObject({
    ok: true,
    message: {
      name: "Reader",
      email: "reader@example.com",
      body: "One\nTwo\nThree",
    },
  });
});

it("reports every field at once", () => {
  expect(
    Object.keys(
      errors({
        kind: "tip",
        name: " ",
        email: "",
        subject: "\u2003",
        body: "",
      }),
    ),
  ).toEqual(["kind", "name", "email", "subject", "body"]);
});

it.each([
  ["name", 120],
  ["subject", 160],
  ["body", 5000],
] as const)("counts %s in characters, up to %i", (field, max) => {
  expect(errors({ [field]: "😀".repeat(max) })).toEqual({});
  expect(errors({ [field]: "😀".repeat(max + 1) })[field]).toContain(
    (max + 1).toLocaleString("en-US"),
  );
});

it.each([
  { name: "Reader\nBcc: other" },
  { name: "Reader\u2028Name" },
  { subject: "Sub\tject" },
  { body: "One\u0007Two" },
  { body: "One\u202eTwo" },
  { body: "One\u0000Two" },
])("refuses hidden formatting in %j", (change) => {
  expect(errors(change)[Object.keys(change)[0] as "name"]).toContain("hidden");
});

it.each(["reader@", "a@example.com,b@example.com", "a b@example.com"])(
  "refuses the address %s",
  (email) => expect(errors({ email }).email).toContain("name@example.com"),
);

it("reads files and missing fields as blank", () => {
  const form = new FormData();
  form.set("body", new File(["x"], "x.txt"));
  form.set("leave_blank", "spam");
  form.set("retry", "1");
  expect(readReaderSubmission(form)).toEqual({
    requestId: "",
    values: { kind: "", name: "", email: "", subject: "", body: "" },
    trapped: true,
    retrying: true,
  });
});

it("treats any unexpected reply as unknown", () => {
  expect(parseReaderSubmissionResult({ ok: true, replayed: true })).toEqual({
    ok: true,
    replayed: true,
  });
  for (const reply of [null, {}, { ok: true }, { ok: false, code: "new" }])
    expect(parseReaderSubmissionResult(reply)).toBeNull();
});
