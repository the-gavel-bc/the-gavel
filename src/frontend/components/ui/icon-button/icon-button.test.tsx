import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { IconButton, IconLink } from "./icon-button";

it("names the control and carries its tooltip text", () => {
  render(<IconButton label="Delete article: Budget vote" icon={<span />} />);
  const button = screen.getByRole("button", {
    name: "Delete article: Budget vote",
  });
  expect(button).toHaveAttribute("data-tooltip", "Delete article: Budget vote");
});

it("Escape hides the tooltip until focus leaves", () => {
  render(<IconButton label="Close" icon={<span />} />);
  const button = screen.getByRole("button", { name: "Close" });
  fireEvent.keyDown(button, { key: "Escape" });
  expect(button).toHaveAttribute("data-tooltip-hidden");
  fireEvent.blur(button);
  expect(button).not.toHaveAttribute("data-tooltip-hidden");
});

it("links share the same tooltip and Escape behavior", () => {
  render(<IconLink href="/x" label="Edit draft: Story" icon={<span />} />);
  const link = screen.getByRole("link", { name: "Edit draft: Story" });
  expect(link).toHaveAttribute("data-tooltip", "Edit draft: Story");
  fireEvent.keyDown(link, { key: "Escape" });
  expect(link).toHaveAttribute("data-tooltip-hidden");
  fireEvent.mouseLeave(link);
  expect(link).not.toHaveAttribute("data-tooltip-hidden");
});

it("Escape hides the tooltip of a hovered control and stops listening on leave", () => {
  render(<IconButton label="Close" icon={<span />} />);
  const button = screen.getByRole("button", { name: "Close" });
  fireEvent.mouseEnter(button);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(button).toHaveAttribute("data-tooltip-hidden");
  fireEvent.mouseLeave(button);
  expect(button).not.toHaveAttribute("data-tooltip-hidden");
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(button).not.toHaveAttribute("data-tooltip-hidden");
});
