import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { draftListFixture } from "../support/draft-list-fixture/draft-list-fixture";
import { setLocalSession } from "../support/local-supabase/local-supabase";
test.describe.configure({ mode: "serial" });
let fixture: ReturnType<typeof draftListFixture>;
test.beforeAll(({}, info) => {
  fixture = draftListFixture(info.project.name, "site");
  fixture.setup();
});
test.afterAll(() => fixture?.cleanup());
test("administrator saves site information", async ({
  context,
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Both projects share one settings record.",
  );
  fixture.ensureSiteUnset();
  await setLocalSession(context, fixture.users.admin);
  await page.goto("/dashboard/admin/site");
  await expect(
    page.getByRole("textbox", { name: "Mission", exact: true }),
  ).toHaveValue("");
  await expect(page.getByLabel("Contact email")).toHaveValue("");
  await expect(page.getByLabel("Instagram URL")).toHaveValue("");
  await page
    .getByRole("textbox", { name: "Mission", exact: true })
    .fill("Synthetic Task 14 browser mission");
  await page.getByRole("button", { name: "Save site information" }).click();
  await expect(page.getByText("Site information saved.")).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("textbox", { name: "Mission", exact: true }),
  ).toHaveValue("Synthetic Task 14 browser mission");
});
test("administrator can open settings and authors cannot", async ({
  context,
  page,
}) => {
  await setLocalSession(context, fixture.users.admin);
  await page.goto("/dashboard/admin/site");
  await expect(page).toHaveTitle("Site information | The Gavel Dashboard");
  const instagram = page.getByLabel("Instagram URL");
  await expect(instagram).toBeVisible();
  await instagram.fill("https://example.com/gavel");
  await page.getByRole("button", { name: "Save site information" }).click();
  await expect(instagram).toBeFocused();
  await expect(instagram).toHaveAccessibleDescription(
    "Enter an HTTPS Instagram profile URL.",
  );
  await setLocalSession(context, fixture.users.author);
  await page.goto("/dashboard/admin/site");
  await expect(page.getByText("Administrator access required.")).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
  await page.goto("/dashboard");
  await expect(page).toHaveTitle("My articles | The Gavel Dashboard");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
});

// Runs through the real API, whose sessions reject a DELETE without WHERE;
// the database tests connect without that guard.
test("administrator adds the About image after a refusal, then removes it", async ({
  context,
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop",
    "Both projects share one About image.",
  );
  await setLocalSession(context, fixture.users.admin);
  await page.goto("/dashboard/admin/site");
  // Never replace an image this test did not add.
  await expect(page.getByRole("button", { name: "Add image" })).toBeVisible();
  const input = page.getByLabel("About page image file");
  const photo = {
    name: "staff.png",
    mimeType: "image/png",
    buffer: await sharp({
      create: { width: 900, height: 600, channels: 3, background: "#bd222c" },
    })
      .png()
      .toBuffer(),
  };
  const description = page.getByLabel("Image description (alt text)");
  // Without a description, the button points at the field and opens no picker.
  let opened = false;
  page.once("filechooser", () => (opened = true));
  await page.getByRole("button", { name: "Add image" }).click();
  await expect(description).toBeFocused();
  await expect(description).toHaveAccessibleDescription(/Describe the image/);
  expect(opened).toBe(false);
  // It sits in the same card style as the form above it.
  const card = (name: string) =>
    page
      .locator("form")
      .filter({ has: page.getByRole("button", { name }) })
      .evaluate((form) => {
        const { backgroundColor, border, borderRadius, padding } =
          getComputedStyle(form);
        const { left, width } = form.getBoundingClientRect();
        return { backgroundColor, border, borderRadius, padding, left, width };
      });
  expect(await card("Add image")).toEqual(await card("Save site information"));
  // A file that still arrives without one is refused the same way.
  await input.setInputFiles(photo);
  await expect(description).toBeFocused();
  // An emptied picker is what lets a browser report the same file again.
  await expect(input).toHaveValue("");
  await description.fill(fixture.aboutImageAlt);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add image" }).click();
  await (await chooser).setFiles(photo);
  await expect(page.getByText("Image saved.")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Remove image" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove image", exact: true })
    .click();
  await expect(page.getByText("Image removed.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Add image" })).toBeVisible();
});
