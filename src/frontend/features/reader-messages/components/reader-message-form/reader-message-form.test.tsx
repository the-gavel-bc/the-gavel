import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
const submit = vi.hoisted(() => vi.fn());
vi.mock(
  "@/backend/reader-messages/reader-submission/reader-submission-action",
  () => ({ submitReaderMessageAction: submit }),
);
import {
  emptyReaderSubmission,
  type ReaderSubmissionState,
} from "@/shared/reader-messages/reader-submission/reader-submission";
import { ReaderMessageForm } from "./reader-message-form";

const requestId = "96000000-0000-4000-8000-000000000001";
const values = {
  kind: "letter",
  name: "Reader",
  email: "reader@example.com",
  subject: "Subject",
  body: "One\nTwo",
};
const state = (
  change: Partial<ReaderSubmissionState>,
): ReaderSubmissionState => ({
  ...emptyReaderSubmission(requestId),
  values,
  ...change,
});
const button = (name: string) => screen.getByRole("button", { name });
const sent = (call: number) =>
  Object.fromEntries(submit.mock.calls[call][1] as FormData);
async function fillIn() {
  render(
    <ReaderMessageForm requestId={requestId} contactEmail="desk@bc.edu" />,
  );
  await userEvent.selectOptions(
    screen.getByLabelText("Message type"),
    values.kind,
  );
  await userEvent.type(screen.getByLabelText("Your name"), values.name);
  await userEvent.type(
    screen.getByLabelText("Your email address"),
    values.email,
  );
  await userEvent.type(screen.getByLabelText("Subject"), values.subject);
  await userEvent.type(screen.getByLabelText("Message"), values.body);
}
// Braces: Vitest would run a returned mock as cleanup.
beforeEach(() => {
  submit.mockReset();
});

it("sends one message, then replaces the form with a focused confirmation", async () => {
  let finish!: (value: ReaderSubmissionState) => void;
  submit.mockReturnValue(new Promise((done) => (finish = done)));
  await fillIn();
  await userEvent.click(button("Send message"));
  expect(screen.getByText("Sending your message…")).toBeVisible();
  expect(button("Send message")).toHaveAttribute("aria-disabled", "true");
  expect(button("Send message")).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(submit).toHaveBeenCalledOnce();
  expect(sent(0)).toMatchObject({ requestId, ...values, leave_blank: "" });
  expect(sent(0)).not.toHaveProperty("retry");
  expect(screen.queryByText("Message sent")).toBeNull();

  finish({ ...emptyReaderSubmission(requestId), status: "sent" });
  expect(await screen.findByText("Message sent")).toBeVisible();
  expect(screen.getByText("Message sent").parentElement).toHaveFocus();
  expect(screen.queryByRole("button")).toBeNull();
  expect(
    screen.getByRole("link", { name: "Send another message" }),
  ).toHaveAttribute("href", "/letters/how-to-submit");
});

it("links each error to its field and keeps everything typed", async () => {
  submit.mockResolvedValue(
    state({
      problem: "invalid",
      errors: { email: "Enter an email address like name@example.com." },
    }),
  );
  await fillIn();
  await userEvent.click(button("Send message"));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveFocus();
  expect(
    within(alert).getByRole("link", { name: /Your email address/ }),
  ).toHaveAttribute("href", "#message-email");
  const email = screen.getByLabelText("Your email address");
  expect(email).toBeInvalid();
  expect(email).toHaveAccessibleDescription(/name@example\.com/);
  expect(screen.getByLabelText("Message")).toHaveValue(values.body);
  expect(screen.getByLabelText("Message")).toHaveAccessibleDescription(
    /5,000 characters/,
  );
});

it("locks the message after a lost connection and retries it exactly", async () => {
  submit
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(state({ status: "unconfirmed", problem: "busy" }))
    .mockResolvedValueOnce(state({ problem: "rate_limited" }));
  await fillIn();
  await userEvent.click(button("Send message"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "We could not confirm that your message was sent",
  );
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.getByText("Letter to the Editor")).toBeVisible();

  await userEvent.click(button("Try again"));
  expect(sent(1)).toEqual({ requestId, retry: "1", ...values });
  expect(await screen.findByRole("alert")).toHaveFocus();
  // Still unknown, so it stays locked.
  expect(screen.queryByRole("textbox")).toBeNull();

  await userEvent.click(button("Try again"));
  expect(sent(2)).toEqual(sent(1));
  expect(
    await screen.findByText(/reached our limit for new messages/),
  ).toBeVisible();
  expect(screen.getByLabelText("Message")).toHaveValue(values.body);
  expect(screen.getByLabelText("Message type")).toHaveValue("letter");
});

it("uses the new ID when the old one was already used", async () => {
  const next = "96000000-0000-4000-8000-000000000002";
  submit.mockResolvedValue(state({ problem: "already_used", requestId: next }));
  await fillIn();
  await userEvent.click(button("Send message"));
  await screen.findByText(/different one was already sent/);
  await userEvent.click(button("Send message"));
  expect(sent(1)).toMatchObject({ requestId: next, ...values });
});

it("hides and then clears the trap field, so a real reader can send", async () => {
  submit.mockResolvedValue(state({ problem: "trap" }));
  await fillIn();
  const trap = document.querySelector<HTMLInputElement>(
    'input[name="leave_blank"]',
  )!;
  expect(screen.queryByRole("textbox", { name: /blank/ })).toBeNull();
  expect(trap).toHaveAttribute("tabindex", "-1");
  trap.value = "autofilled";
  await userEvent.click(button("Send message"));
  await screen.findByText(/hidden field/);
  expect(trap).toHaveValue("");
});

it("shows the notices, and the contact email only when one is set", () => {
  const { rerender } = render(
    <ReaderMessageForm requestId={requestId} contactEmail="desk?x@bc.edu" />,
  );
  expect(screen.getByRole("link", { name: "desk?x@bc.edu" })).toHaveAttribute(
    "href",
    "mailto:desk%3Fx@bc.edu",
  );
  expect(screen.getByText(/does not guarantee/)).toBeVisible();
  expect(screen.getByText(/one year after it arrives/)).toBeVisible();
  rerender(<ReaderMessageForm requestId={requestId} contactEmail={null} />);
  expect(screen.queryByText(/Can’t use this form/)).toBeNull();
});

it("checks the form first, so an incomplete message is never sent or locked", async () => {
  submit.mockRejectedValue(new Error("offline"));
  render(<ReaderMessageForm requestId={requestId} contactEmail={null} />);
  await userEvent.type(screen.getByLabelText("Your name"), "Reader");
  await userEvent.click(button("Send message"));
  expect(
    within(await screen.findByRole("alert")).getAllByRole("link"),
  ).toHaveLength(4);
  expect(submit).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Your name")).toHaveValue("Reader");
  // Pressing it again with the same errors returns to the summary.
  await userEvent.click(button("Send message"));
  expect(screen.getByRole("alert")).toHaveFocus();
});
