"use client";
import { useEffect, useId, useRef } from "react";
import { usePathname } from "next/navigation";
import { useLinkStatus } from "next/link";
import { GuardedDashboardLink as Link } from "../guarded-dashboard-link/guarded-dashboard-link";
import styles from "./dashboard-nav.module.css";

const workspace = [
  { href: "/dashboard", label: "My articles", exact: true },
  { href: "/dashboard/profile", label: "Profile" },
];
const review = { href: "/dashboard/review", label: "Review queue" };
const admin = [
  { href: "/dashboard/admin/articles", label: "All articles" },
  { href: "/dashboard/admin/audit", label: "Article activity" },
  { href: "/dashboard/admin/homepage", label: "Homepage" },
  { href: "/dashboard/admin/members", label: "Memberships" },
  { href: "/dashboard/admin/taxonomy", label: "Taxonomy" },
  { href: "/dashboard/admin/site", label: "Site information" },
  { href: "/dashboard/admin/media-cleanup", label: "Media cleanup" },
];

type Item = { href: string; label: string; exact?: boolean };

/** Every top-level dashboard page and its navigation label. */
export const dashboardPages: Item[] = [...workspace, review, ...admin];

// Marks the clicked link while its page loads, so slow server renders still
// get instant feedback. Without JavaScript, links are ordinary page loads.
function PendingLabel({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return (
    <>
      {label}
      <span
        className={styles.pending}
        data-pending={pending}
        aria-hidden="true"
      />
    </>
  );
}

export function isActive(pathname: string, { href, exact }: Item) {
  return exact
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

function Group({
  title,
  items,
  pathname,
}: {
  title: string;
  items: Item[];
  pathname: string;
}) {
  const headingId = useId();
  return (
    <>
      {/* Hidden on narrow screens, but still the list's accessible name. */}
      <p id={headingId} className={styles.heading}>
        {title}
      </p>
      <ul className={styles.list} aria-labelledby={headingId}>
        {items.map((item) => (
          <li key={item.href}>
            <Link
              className={styles.link}
              href={item.href}
              prefetch={false}
              aria-current={isActive(pathname, item) ? "page" : undefined}
            >
              <PendingLabel label={item.label} />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export function DashboardNav({
  isAdmin,
  canReview = isAdmin,
}: {
  isAdmin: boolean;
  /** Editors and administrators see the review queue. */
  canReview?: boolean;
}) {
  const pathname = usePathname() ?? "";
  const nav = useRef<HTMLElement>(null);
  // Keeps the current page visible in the horizontally scrolling mobile list.
  useEffect(() => {
    nav.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [pathname]);
  return (
    <nav ref={nav} className={styles.nav} aria-label="Dashboard navigation">
      <Group
        title="Workspace"
        items={
          canReview ? [workspace[0], review, ...workspace.slice(1)] : workspace
        }
        pathname={pathname}
      />
      {isAdmin ? (
        <Group title="Admin" items={admin} pathname={pathname} />
      ) : null}
    </nav>
  );
}
