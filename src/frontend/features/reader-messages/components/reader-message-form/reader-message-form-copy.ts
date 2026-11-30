import type {
  ReaderSubmissionField,
  ReaderSubmissionState,
} from "@/shared/reader-messages/reader-submission/reader-submission";

export const labels: Record<ReaderSubmissionField, string> = {
  kind: "Message type",
  name: "Your name",
  email: "Your email address",
  subject: "Subject",
  body: "Message",
};
export const problems: Record<
  NonNullable<ReaderSubmissionState["problem"]>,
  string
> = {
  invalid: "Your message was not sent. Fix these and send it again:",
  trap: "Your message was not sent, because a hidden field that should be blank was filled in. A browser extension may have done this. The field is blank again, so you can send your message now.",
  rate_limited:
    "Your message was not sent, because we have reached our limit for new messages. Your message is still here. Try again in a few minutes, or tomorrow if that does not work.",
  busy: "Your message was not sent, because we are receiving other messages. Wait a moment, then send it again.",
  already_used:
    "This message was not sent, because a different one was already sent from this page. If you want to send this one too, send it again.",
  failed:
    "Your message was not sent. Please try again later. Your message is still here.",
};
