"use client";
import Link from "next/link";
import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { Button } from "../button/button";
import buttonStyles from "../button/button.module.css";
import styles from "./icon-button.module.css";

/**
 * A square button showing only an icon. `label` is its accessible name and
 * the tooltip shown on hover and keyboard focus.
 */
// Escape hides the tooltip until the pointer or focus leaves (WCAG 1.4.13).
const hideTooltip = (element: HTMLElement) =>
  element.setAttribute("data-tooltip-hidden", "");
const showTooltip = (element: HTMLElement) =>
  element.removeAttribute("data-tooltip-hidden");

// A hovered (not focused) control never sees keydown, so while the pointer is
// over it a document-level listener lets Escape dismiss the tooltip too.
function useHoverEscape() {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return {
    enter(element: HTMLElement) {
      if (stop.current) return;
      const onKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") hideTooltip(element);
      };
      document.addEventListener("keydown", onKey);
      stop.current = () => {
        document.removeEventListener("keydown", onKey);
        stop.current = null;
      };
    },
    leave: () => stop.current?.(),
  };
}

export function IconButton({
  label,
  icon,
  className,
  onKeyDown,
  onBlur,
  onMouseEnter,
  onMouseLeave,
  ...props
}: Omit<ComponentProps<typeof Button>, "children" | "aria-label"> & {
  label: string;
  icon: ReactNode;
}) {
  const hover = useHoverEscape();
  return (
    <Button
      {...props}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.key === "Escape") hideTooltip(event.currentTarget);
      }}
      onBlur={(event) => {
        onBlur?.(event);
        showTooltip(event.currentTarget);
      }}
      onMouseEnter={(event) => {
        onMouseEnter?.(event);
        hover.enter(event.currentTarget);
      }}
      onMouseLeave={(event) => {
        onMouseLeave?.(event);
        hover.leave();
        showTooltip(event.currentTarget);
      }}
      className={[styles.iconButton, className].filter(Boolean).join(" ")}
      aria-label={label}
      data-tooltip={label}
    >
      {icon}
    </Button>
  );
}

/** A link styled like a secondary icon button, for actions that navigate. */
export function IconLink({
  label,
  icon,
  className,
  onKeyDown,
  onBlur,
  onMouseEnter,
  onMouseLeave,
  ...props
}: Omit<ComponentProps<typeof Link>, "children" | "aria-label"> & {
  label: string;
  icon: ReactNode;
}) {
  const hover = useHoverEscape();
  return (
    <Link
      prefetch={false}
      {...props}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.key === "Escape") hideTooltip(event.currentTarget);
      }}
      onBlur={(event) => {
        onBlur?.(event);
        showTooltip(event.currentTarget);
      }}
      onMouseEnter={(event) => {
        onMouseEnter?.(event);
        hover.enter(event.currentTarget);
      }}
      onMouseLeave={(event) => {
        onMouseLeave?.(event);
        hover.leave();
        showTooltip(event.currentTarget);
      }}
      className={[buttonStyles.button, styles.iconButton, className]
        .filter(Boolean)
        .join(" ")}
      data-variant="secondary"
      aria-label={label}
      data-tooltip={label}
    >
      {icon}
    </Link>
  );
}
