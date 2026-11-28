import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = process.cwd();
const { crons } = JSON.parse(
  readFileSync(join(root, "vercel.json"), "utf8"),
) as { crons: { path: string }[] };

it("declares at least one cron", () => expect(crons.length).toBeGreaterThan(0));

it.each(crons.map((cron) => cron.path))(
  "%s maps to a route that refuses unauthorized cron requests",
  (path) => {
    const file = join(root, "src/app", path, "route.ts");
    expect(existsSync(file), file).toBe(true);
    expect(readFileSync(file, "utf8")).toContain("refuseCronRequest(request)");
  },
);
