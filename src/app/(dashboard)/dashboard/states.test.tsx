import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import ErrorBoundary from "./error";
it("shows a generic safe retry and dashboard recovery without error details", async () => {
  const reset = vi.fn();
  render(
    <ErrorBoundary error={new Error("private SQL secret")} reset={reset} />,
  );
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent("Something went wrong loading this page");
  expect(alert.textContent).not.toMatch(/articles/i);
  expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  expect(screen.queryByText(/private SQL secret/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(reset).toHaveBeenCalledOnce();
  expect(
    screen.getByRole("link", { name: "Back to the dashboard" }),
  ).toHaveAttribute("href", "/dashboard");
});
