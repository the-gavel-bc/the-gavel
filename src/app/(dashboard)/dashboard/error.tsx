"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { Button } from "@/frontend/components/ui/button/button";
export default function ErrorBoundary({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The failed page's content is gone, so move focus to the explanation.
  useEffect(() => heading.current?.focus(), []);
  return (
    <section aria-labelledby="dashboard-error-title">
      <div role="alert">
        <h1 id="dashboard-error-title" ref={heading} tabIndex={-1}>
          Something went wrong loading this page
        </h1>
        <p>Try again, or return to the dashboard.</p>
      </div>
      <Button onClick={reset}>Try again</Button>
      <p>
        <Link href="/dashboard" prefetch={false}>
          Back to the dashboard
        </Link>
      </p>
    </section>
  );
}
