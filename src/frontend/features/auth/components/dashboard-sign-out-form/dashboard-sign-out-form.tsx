"use client";
import { useRef } from "react";
import { Button } from "@/frontend/components/ui/button/button";
import { useDraftLeaveCheck } from "../../../../components/dashboard/draft-navigation-guard/draft-navigation-guard";
export function DashboardSignOutForm({
  action,
}: {
  action: () => Promise<void>;
}) {
  const { isDirty, confirmLeave } = useDraftLeaveCheck();
  // Set once the visitor accepted leaving, so the re-submit goes through.
  const confirmed = useRef(false);
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (confirmed.current || !isDirty()) {
          confirmed.current = false;
          return;
        }
        event.preventDefault();
        const form = event.currentTarget;
        void confirmLeave().then((ok) => {
          if (!ok) return;
          confirmed.current = true;
          form.requestSubmit();
        });
      }}
    >
      <Button type="submit">Sign out</Button>
    </form>
  );
}
