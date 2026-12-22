import { dbContainer } from "../support/db-container/db-container";
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { expectVisibleFocus } from "../support/focus/focus";

test("About and submission navigation work without JavaScript", async ({
  browser,
}, info) => {
  const context = await browser.newContext({
    ...info.project.use,
    javaScriptEnabled: false,
  });
  try {
    const page = await context.newPage();
    const response = await page.goto("/about");
    expect(response?.status()).toBe(200);
    expect(response?.headers()["cache-control"]).toContain("no-store");
    const main = page.getByRole("main");
    await expect(main).toHaveCount(1);
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(
      "About The Gavel",
    );
    const submit = main.getByRole("link", { name: "How to Submit" });
    await submit.focus();
    await expectVisibleFocus(submit);
    await submit.click();
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(
      "How to Submit",
    );
    await expect(
      main.getByRole("button", { name: "Send message" }),
    ).toBeVisible();
    await main.getByRole("link", { name: "About The Gavel" }).click();
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(
      "About The Gavel",
    );
  } finally {
    await context.close();
  }
});

// Changes the one site settings record and restores it, so it runs alone.
test(
  "configured, unset and unsafe public copy stays readable and safe",
  { tag: "@exclusive" },
  async ({ browser }, info) => {
    const sql = (statement: string) =>
      execFileSync(
        "docker",
        [
          "exec",
          "-i",
          dbContainer(),
          "psql",
          "-U",
          "postgres",
          "-d",
          "postgres",
          "-XAtq",
          "-v",
          "ON_ERROR_STOP=1",
        ],
        { input: statement, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
      ).trim();
    const original = JSON.parse(
      sql("select to_jsonb(s) from public.site_information s;"),
    );
    const update = (data: Record<string, string | null>) =>
      sql(
        `update public.site_information s set mission=v.mission,contact_email=v.contact_email,instagram_url=v.instagram_url,submission_instructions=v.submission_instructions from jsonb_to_record('${JSON.stringify(data).replaceAll("'", "''")}'::jsonb) v(mission text,contact_email text,instagram_url text,submission_instructions text);`,
      );
    const context = await browser.newContext({
      ...info.project.use,
      javaScriptEnabled: false,
    });
    try {
      const page = await context.newPage();
      // The narrowest supported width is where long copy would overflow.
      await page.setViewportSize({ width: 320, height: 900 });
      update({
        mission: "Synthetic mission.\nNext line.\n\nSecond mission paragraph.",
        submission_instructions:
          "Synthetic instructions.\n\n" + "Longword".repeat(400),
        contact_email: "desk?letters@bc.edu",
        instagram_url: "https://www.instagram.com/synthetic_gavel/",
      });
      await page.goto("/about");
      const main = page.getByRole("main");
      const mission = main.getByRole("region", { name: "Our mission" });
      const contact = main.getByRole("region", { name: "Stay Connected" });
      const navigation = main.getByRole("navigation", {
        name: "Publication information",
      });
      await expect(mission.locator("p")).toHaveCount(2);
      expect(
        await mission
          .locator("p")
          .first()
          .evaluate((p) => getComputedStyle(p).whiteSpace),
      ).toBe("pre-line");
      await expect(
        contact.getByRole("link", { name: "desk?letters@bc.edu" }),
      ).toHaveAttribute("href", "mailto:desk%3Fletters@bc.edu");
      const instagram = contact.getByRole("link", { name: "Instagram" });
      await expect(instagram).toHaveAttribute(
        "href",
        "https://www.instagram.com/synthetic_gavel/",
      );
      await instagram.focus();
      await expectVisibleFocus(instagram);
      const narrowMission = (await mission.boundingBox())!;
      const narrowContact = (await contact.boundingBox())!;
      expect(narrowContact.y).toBeGreaterThanOrEqual(
        narrowMission.y + narrowMission.height,
      );
      expect((await navigation.boundingBox())!.y).toBeGreaterThanOrEqual(
        narrowContact.y + narrowContact.height,
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);

      await page.setViewportSize({ width: 1280, height: 900 });
      const wideMission = (await mission.boundingBox())!;
      const wideContact = (await contact.boundingBox())!;
      expect(wideContact.x).toBeGreaterThanOrEqual(
        wideMission.x + wideMission.width,
      );
      expect(wideContact.y).toBe(wideMission.y);
      expect((await navigation.boundingBox())!.x).toBe(wideMission.x);
      await page.setViewportSize({ width: 320, height: 900 });
      await page.goto("/letters/how-to-submit");
      await expect(main.getByText("Longword".repeat(400))).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
      ).toBe(false);
      update({
        mission: null,
        submission_instructions: null,
        contact_email: null,
        instagram_url: null,
      });
      for (const path of ["/about", "/letters/how-to-submit"]) {
        await page.goto(path);
        const about = path === "/about";
        await expect(main.getByText(/not available yet/)).toHaveCount(
          about ? 1 : 0,
        );
        await expect(
          main.getByRole("region", { name: "Stay Connected" }),
        ).toHaveCount(0);
        // The form works without copy, so only About is left out of search.
        await expect(
          page.locator('meta[name="robots"][content*="noindex"]'),
        ).toHaveCount(about ? 1 : 0);
      }
      update({
        mission: "<script>window.informationInjected=true</script>",
        submission_instructions: "bad\u0001text",
        contact_email: "bad@",
        instagram_url: "https://instagram.com.evil.test/x",
      });
      for (const path of ["/about", "/letters/how-to-submit"]) {
        await page.goto(path);
        await expect(main.getByText(/not available yet/)).toHaveCount(
          path === "/about" ? 1 : 0,
        );
        await expect(main.getByText("bad@")).toHaveCount(0);
        await expect(
          main.getByRole("region", { name: "Stay Connected" }),
        ).toHaveCount(0);
        await expect(main.locator("script")).toHaveCount(0);
      }
    } finally {
      await context.close();
      update(original);
      expect(
        JSON.parse(sql("select to_jsonb(s) from public.site_information s;")),
      ).toEqual(original);
    }
  },
);
