import { expect, it } from "vitest";
import { freshDatabaseProblem } from "./fresh-database";

it("accepts a database with no imported demo articles", () => {
  expect(freshDatabaseProblem(0)).toBeNull();
});

it("names what is in the way and how to get past it", () => {
  const message = freshDatabaseProblem(37);
  expect(message).toContain("37 imported demo articles");
  expect(message).toContain("pnpm test:db:clean");
  expect(message).toContain("GAVEL_ALLOW_DEMO_DATA=1");
});
