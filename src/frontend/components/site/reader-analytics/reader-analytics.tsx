"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { usePathname } from "next/navigation";

const nonReaderPath =
  /^\/(?:dashboard|sign-in|access-pending|auth|api)(?:\/|$)/;

function filterPageView(event: BeforeSendEvent): BeforeSendEvent | null {
  const url = new URL(event.url);
  // The script can stay loaded after a reader navigates to the private desk.
  if (nonReaderPath.test(url.pathname)) return null;

  url.search = "";
  url.hash = "";
  return { ...event, url: url.href };
}

export function ReaderAnalytics() {
  const pathname = usePathname();
  if (nonReaderPath.test(pathname)) return null;

  return <Analytics beforeSend={filterPageView} />;
}
