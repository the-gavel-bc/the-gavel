"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useLinkStatus } from "next/link";
import { GuardedDashboardLink as Link } from "../guarded-dashboard-link/guarded-dashboard-link";
import styles from "./dashboard-nav.module.css";

const workspace = [
  { href: "/dashboard", label: "My articles", exact: true },
  { href: "/dashboard/profile", label: "Profile" },
];
const review = { href: "/dashboard/review", label: "Review queue" };
const inbox = { href: "/dashboard/inbox", label: "Reader inbox" };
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
export const dashboardPages: Item[] = [...workspace, review, inbox, ...admin];

// Marks the clicked link while its page loads, so slow server renders still
// get instant feedback. Without JavaScript, links are ordinary page loads.
function PendingLabel({ label, count }: { label: string; count?: ReactNode }) {
  const { pending } = useLinkStatus();
  return (
    <>
      {label}
      {count}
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
  inboxCount,
}: {
  title: string;
  items: Item[];
  pathname: string;
  inboxCount?: ReactNode;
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
              <PendingLabel
                label={item.label}
                count={item.href === inbox.href ? inboxCount : undefined}
              />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Open messages waiting, on the Reader inbox link. */
export function NavCount({ count }: { count: number }) {
  const shown = count > 99 ? "99+" : String(count);
  return (
    <>
      <span className={styles.count} aria-hidden="true">
        {shown}
      </span>
      <span className={styles.srOnly}>{` (${shown} open)`}</span>
    </>
  );
}

export function DashboardNav({
  isAdmin,
  canReview = isAdmin,
  inboxCount,
}: {
  isAdmin: boolean;
  /** Editors and administrators see the review queue and reader inbox. */
  canReview?: boolean;
  inboxCount?: ReactNode;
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
          canReview
            ? [workspace[0], review, inbox, ...workspace.slice(1)]
            : workspace
        }
        pathname={pathname}
        inboxCount={inboxCount}
      />
      {isAdmin ? (
        <Group title="Admin" items={admin} pathname={pathname} />
      ) : null}
    </nav>
  );
}
