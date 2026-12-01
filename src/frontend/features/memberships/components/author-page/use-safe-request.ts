"use client";
import { useRef, useState } from "react";
import type { AuthorPageFailure } from "@/shared/profiles/author-page/author-page";

export const failureMessages: Record<AuthorPageFailure["code"], string> = {
  invalid_input: "That could not be done. Reload and try again.",
  forbidden: "Your administrator access no longer allows this.",
  not_found:
    "This is no longer available. The page, invitation or credit may have changed. Reload to see the latest.",
  conflict: "This changed after you opened it. Reload and review it again.",
  request_conflict: "This request cannot be used again. Reload and try again.",
  name_required:
    "Add this person's name first: use Add people with the same email and role, and include their name.",
  not_connectable:
    "This credit can no longer be connected. Reload to see the latest.",
  unavailable:
    "We could not confirm whether this was saved. Retry the same request before doing anything else.",
};

// One change at a time. If its result is unknown, only the same request can be
// sent again, so a change is never made twice.
export function useSafeRequest(onStart: () => void) {
  const [working, setWorking] = useState("");
  const [failure, setFailure] = useState<AuthorPageFailure["code"] | null>(
    null,
  );
  const [retry, setRetry] = useState<(() => Promise<void>) | null>(null);
  const busy = useRef(false);
  const unknown = useRef(false);

  async function send<T extends { ok: true }>(
    label: string,
    call: () => Promise<T | AuthorPageFailure>,
    onSaved: (result: T) => void,
  ): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    setWorking(label);
    onStart();
    // During a retry, keep the message and its button on screen.
    if (!unknown.current) setFailure(null);
    let result: T | AuthorPageFailure;
    try {
      result = await call();
    } catch {
      result = { ok: false, code: "unavailable" };
    }
    busy.current = false;
    setWorking("");
    unknown.current = !result.ok && result.code === "unavailable";
    if (result.ok) {
      setFailure(null);
      setRetry(null);
      onSaved(result);
      return;
    }
    setFailure(result.code);
    setRetry(
      result.code === "unavailable"
        ? () => () => send(label, call, onSaved)
        : null,
    );
  }
  // Refs, not state: a caller may have waited on a dialog since it last rendered.
  const run: typeof send = async (label, call, onSaved) => {
    if (!unknown.current) await send(label, call, onSaved);
  };
  return {
    run,
    working,
    failure,
    retry,
    blocked: Boolean(working) || Boolean(retry),
    // Never hides the only way to retry.
    clear: () => {
      if (!unknown.current) setFailure(null);
    },
  };
}
export type SafeRequest = ReturnType<typeof useSafeRequest>;
