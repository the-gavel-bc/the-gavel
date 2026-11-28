import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import {
  DraftNavigationProvider,
  useDraftNavigationGuard,
  useDraftLeaveCheck,
} from "./draft-navigation-guard";
import { DashboardSignOutForm } from "@/frontend/features/auth/components/dashboard-sign-out-form/dashboard-sign-out-form";
function Editor({ dirty }: { dirty: boolean }) {
  useDraftNavigationGuard(dirty);
  const { confirmLeave } = useDraftLeaveCheck();
  return (
    <button
      onClick={async () => {
        if (await confirmLeave()) window.location.hash = "left";
      }}
    >
      Leave
    </button>
  );
}
it("warns while dirty, cancels deliberate leave in page, and cleans up after confirmation or unmount", async () => {
  const native = vi.spyOn(window, "confirm");
  const { rerender, unmount } = render(
    <DraftNavigationProvider>
      <Editor dirty />
    </DraftNavigationProvider>,
  );
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: "Leave" }));
  expect(
    screen.getByRole("alertdialog", { name: "Leave this page?" }),
  ).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Stay on page" }));
  expect(window.location.hash).not.toBe("#left");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  rerender(
    <DraftNavigationProvider>
      <Editor dirty={false} />
    </DraftNavigationProvider>,
  );
  const clean = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(clean);
  expect(clean.defaultPrevented).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Leave" }));
  expect(window.location.hash).toBe("#left");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(native).not.toHaveBeenCalled();
  unmount();
  const after = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(after);
  expect(after.defaultPrevented).toBe(false);
  window.location.hash = "";
  native.mockRestore();
});
it("asks in page before sign-out submits its server action", async () => {
  const action = vi.fn(async () => {});
  render(
    <DraftNavigationProvider>
      <Editor dirty />
      <DashboardSignOutForm action={action} />
    </DraftNavigationProvider>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await userEvent.click(screen.getByRole("button", { name: "Stay on page" }));
  expect(action).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await userEvent.click(screen.getByRole("button", { name: "Leave page" }));
  expect(action).toHaveBeenCalledOnce();
});
