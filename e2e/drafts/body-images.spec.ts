import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { draftListFixture } from "../support/draft-list-fixture/draft-list-fixture";
import { setLocalSession } from "../support/local-supabase/local-supabase";

test.describe.configure({ mode: "serial" });
let fixture: ReturnType<typeof draftListFixture>;
test.beforeAll(({}, info) => {
  fixture = draftListFixture(info.project.name, "bodyMedia");
  fixture.setup();
});
test.afterAll(() => fixture?.cleanup());

test("owner inserts and reopens an accessible private body image", async ({
  context,
  page,
}) => {
  await setLocalSession(context, fixture.users.author);
  await page.goto(`/dashboard/articles/${fixture.id(21)}`);
  const png = await sharp({
    create: { width: 12, height: 8, channels: 3, background: "#bd222c" },
  })
    .png()
    .toBuffer();
  await page.getByLabel("Body image file").setInputFiles({
    name: "synthetic.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect(page.getByText("Image ready to insert.")).toBeVisible();
  const newImage = page.getByRole("group", { name: "New body image" });
  await newImage.getByLabel("Alt text").fill("Red newsroom graphic");
  await newImage.getByLabel("Credit (optional)").fill("Staff photographer");
  await page.getByRole("button", { name: "Insert body image" }).click();
  // The editor shows a one-line placeholder, and writing continues after it.
  const body = page.getByRole("textbox", { name: "Article body" });
  const chip = body.locator(".draft-image-chip");
  await expect(chip).toHaveText(/\[synthetic\.png\]/);
  await page.keyboard.type("Text after the photo.");
  await expect(body.locator("p").last()).toHaveText("Text after the photo.");
  expect(
    await body.evaluate((root) =>
      [...root.children].map((node) =>
        node.classList.contains("draft-image-chip") ? "image" : node.tagName,
      ),
    ),
  ).toEqual(expect.arrayContaining(["image", "P"]));
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Draft saved" }),
  ).toBeVisible();
  await page.reload();
  await expect(chip).toHaveText(/\[synthetic\.png\]/);
  // Hovering shows a small preview of the private image.
  await chip.hover();
  const preview = chip.locator(".draft-image-preview img");
  await expect(preview).toHaveAttribute(
    "src",
    /\/api\/articles\/[^/]+\/media\/[^/]+/,
  );
  await expect(preview).toBeVisible();
  // Clicking opens its settings beside it; Escape closes them.
  await chip.click();
  const settings = page.getByRole("dialog", { name: "Image settings" });
  await expect(settings.getByLabel("Alt text")).toHaveValue(
    "Red newsroom graphic",
  );
  await expect(settings.getByLabel("Credit (optional)")).toHaveValue(
    "Staff photographer",
  );
  await settings.getByLabel("Caption (optional)").press("Escape");
  await expect(settings).toHaveCount(0);
});

test("another author cannot read a private body image", async ({ browser }) => {
  const blocks = fixture.article(21).article.content.document.content as {
    type: string;
    attrs?: { assetId?: string };
  }[];
  const assetId = blocks.find((block) => block.type === "image")?.attrs
    ?.assetId;
  expect(assetId).toBeTruthy();
  const context = await browser.newContext();
  try {
    await setLocalSession(context, fixture.users.other);
    const page = await context.newPage();
    const response = await page.goto(
      `/api/articles/${fixture.id(21)}/media/${assetId}`,
    );
    expect(response?.status()).toBe(404);
  } finally {
    await context.close();
  }
});

test("authorized reader sees saved body text and image without JavaScript", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    await setLocalSession(context, fixture.users.author);
    const page = await context.newPage();
    await page.goto(`/dashboard/articles/${fixture.id(21)}`);
    await expect(
      page.getByRole("region", { name: "Read-only article body" }),
    ).toBeVisible();
    await expect(
      page.getByRole("img", { name: "Red newsroom graphic" }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Read-only article body" }),
    ).toContainText("Photo: Staff photographer");
  } finally {
    await context.close();
  }
});

test("a camera-sized photo is shrunk below the hosting upload limit", async ({
  context,
  page,
}) => {
  await setLocalSession(context, fixture.users.author);
  // Record the size of each uploaded file as the browser sends it.
  await page.addInitScript(() => {
    const send = window.fetch.bind(window);
    const uploads: number[] = [];
    (window as unknown as { uploads: number[] }).uploads = uploads;
    window.fetch = (input, init) => {
      const file = init?.body instanceof FormData && init.body.get("file");
      if (file instanceof Blob) uploads.push(file.size);
      return send(input, init);
    };
  });
  await page.goto(`/dashboard/articles/${fixture.id(21)}`);
  const [width, height] = [5000, 3750];
  const raw = await sharp(randomBytes(width * height * 3), {
    raw: { width, height, channels: 3 },
  })
    .blur(1.2)
    .raw()
    .toBuffer();
  const photo = await sharp(raw, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 92 })
    .toBuffer();
  // Vercel rejects function request bodies over 4.5 MB.
  const limit = 4.5 * 1024 * 1024;
  expect(photo.byteLength).toBeGreaterThan(limit);
  await page.getByRole("button", { name: "Insert image" }).click();
  await page.getByLabel("Body image file").setInputFiles({
    name: "camera.jpg",
    mimeType: "image/jpeg",
    buffer: photo,
  });
  // Shrinking and re-encoding 19 megapixels can pass 5 s on a busy machine.
  await expect(page.getByText("Image ready to insert.")).toBeVisible({
    timeout: 15_000,
  });
  const sent = await page.evaluate(
    () => (window as unknown as { uploads: number[] }).uploads,
  );
  expect(sent).toHaveLength(1);
  expect(sent[0]).toBeLessThan(limit);
  await expect(page.getByText("Image ready to insert.")).toBeVisible();
  await page
    .getByRole("group", { name: "New body image" })
    .getByLabel("Alt text")
    .fill("Camera photo");
  await page.getByRole("button", { name: "Insert body image" }).click();
  await expect(page.getByText("[camera.jpg]")).toBeVisible();
});
