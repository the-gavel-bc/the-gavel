"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useConfirm } from "@/frontend/components/ui/confirm-dialog/use-confirm";
type GuardContext = {
  register: (check: () => boolean) => () => void;
  /** Synchronous: link and form handlers must decide to cancel immediately. */
  isDirty: () => boolean;
  /** Asks in the page; resolves true when there is nothing to lose. */
  confirmLeave: () => Promise<boolean>;
};
const Context = createContext<GuardContext | null>(null);
const fallback: GuardContext = {
  register: () => () => {},
  isDirty: () => false,
  confirmLeave: async () => true,
};
export function DraftNavigationProvider({ children }: { children: ReactNode }) {
  const check = useRef<(() => boolean) | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const register = useCallback((next: () => boolean) => {
    check.current = next;
    return () => {
      if (check.current === next) check.current = null;
    };
  }, []);
  const isDirty = useCallback(() => Boolean(check.current?.()), []);
  const confirmLeave = useCallback(
    async () =>
      !check.current?.() ||
      confirm({
        title: "Leave this page?",
        message:
          "You have unsaved or unconfirmed changes. Input kept only in this tab may be lost.",
        confirmLabel: "Leave page",
        cancelLabel: "Stay on page",
        danger: true,
      }),
    [confirm],
  );
  const value = useMemo(
    () => ({ register, isDirty, confirmLeave }),
    [register, isDirty, confirmLeave],
  );
  return (
    <Context.Provider value={value}>
      {children}
      {confirmDialog}
    </Context.Provider>
  );
}
export function useDraftLeaveCheck() {
  return useContext(Context) ?? fallback;
}
// The browser's own beforeunload prompt (reload, tab close, address bar)
// cannot be replaced by an in-page dialog, so it stays as is.
export function useDraftNavigationGuard(shouldWarn: boolean) {
  const context = useContext(Context);
  useEffect(() => {
    if (!shouldWarn) return;
    const cleanup = context?.register(() => true);
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      cleanup?.();
      window.removeEventListener("beforeunload", warn);
    };
  }, [context, shouldWarn]);
}
