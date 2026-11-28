"use client";
import Link from "next/link";
import { useRef, type ComponentProps } from "react";
import { useDraftLeaveCheck } from "../draft-navigation-guard/draft-navigation-guard";
export function GuardedDashboardLink({
  onNavigate,
  href,
  ...props
}: ComponentProps<typeof Link>) {
  const { isDirty, confirmLeave } = useDraftLeaveCheck();
  const anchor = useRef<HTMLAnchorElement>(null);
  // Set once the visitor agreed to leave, so the repeated click goes through.
  const confirmed = useRef(false);
  return (
    <Link
      {...props}
      ref={anchor}
      href={href}
      onNavigate={(event) => {
        if (
          confirmed.current ||
          typeof href !== "string" ||
          href.startsWith("#") ||
          !isDirty()
        ) {
          confirmed.current = false;
          onNavigate?.(event);
          return;
        }
        // The in-page dialog is asynchronous, so cancel now and click again
        // (through the same navigation path) once the visitor agrees.
        event.preventDefault();
        void confirmLeave().then((ok) => {
          if (!ok) return;
          confirmed.current = true;
          anchor.current?.click();
        });
      }}
    />
  );
}
