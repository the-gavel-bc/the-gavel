import { excludedMetadata } from "@/backend/reader/public-metadata/public-metadata";
import { Suspense, type ReactNode } from "react";
import { NavCount } from "@/frontend/components/dashboard/dashboard-nav/dashboard-nav";
import { countOpenReaderMessages } from "@/backend/reader-messages/reader-inbox/reader-inbox";
import { DashboardShell } from "@/frontend/components/dashboard/dashboard-shell/dashboard-shell";
import { requireActiveMembership } from "@/backend/auth/access/access";
import { signOut } from "@/backend/auth/actions/actions";
import { DashboardSignOutForm } from "@/frontend/features/auth/components/dashboard-sign-out-form/dashboard-sign-out-form";
import { DraftNavigationProvider } from "@/frontend/components/dashboard/draft-navigation-guard/draft-navigation-guard";
export const metadata = {
  ...excludedMetadata("Dashboard"),
  title: { default: "Dashboard", template: "%s | The Gavel Dashboard" },
};
async function OpenMessageCount() {
  const count = await countOpenReaderMessages();
  return count ? <NavCount count={count} /> : null;
}

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const access = await requireActiveMembership();
  return (
    <DraftNavigationProvider>
      <DashboardShell
        displayName={access.displayName}
        isAdmin={access.role === "administrator"}
        canReview={access.role !== "author"}
        inboxCount={
          access.role === "author" ? undefined : (
            // Streams in later, so no dashboard page waits for the count.
            <Suspense fallback={null}>
              <OpenMessageCount />
            </Suspense>
          )
        }
        accountAction={<DashboardSignOutForm action={signOut} />}
      >
        {children}
      </DashboardShell>
    </DraftNavigationProvider>
  );
}
