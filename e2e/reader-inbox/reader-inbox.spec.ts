import { expect, test } from "@playwright/test";
import { setLocalSession } from "../support/local-supabase/local-supabase";
import { roleFixture } from "../support/role-fixture/role-fixture";

// Both projects share one inbox, so these find their own messages by subject
// and never rely on the total number of open messages.
test.describe.configure({ mode: "serial" });
let fixture: ReturnType<typeof roleFixture>;
let unsafe: string;
let plain: string;
test.beforeAll(({}, info) => {
  fixture = roleFixture(info.project.name, "inbox");
  fixture.setup();
  fixture.seedMessages();
  unsafe = `Inbox ${info.project.name} unsafe`;
  plain = `Inbox ${info.project.name} plain`;
});
test.afterAll(() => fixture?.cleanup());

test("authors and signed-out visitors cannot reach the inbox", async ({
  context,
  page,
}) => {
  const message = `/dashboard/inbox/${fixture.id(1)}`;
  await page.goto(message);
  await expect(page).toHaveURL(/\/sign-in/);
  await setLocalSession(context, fixture.users.author);
  for (const path of ["/dashboard/inbox", message]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText(fixture.readerEmail)).toHaveCount(0);
  }
  await expect(page.getByRole("link", { name: /Reader inbox/ })).toHaveCount(0);
});

test("an editor reads inert text, closes, reopens and is told of a conflict", async ({
  context,
  page,
}) => {
  await setLocalSession(context, fixture.users.editor);
  await page.goto("/dashboard");
  await page
    .getByRole("link", { name: /^Reader inbox \(\d+\+? open\)$/ })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Reader inbox" }),
  ).toBeVisible();
  // Lists show who wrote, not their address or message.
  await expect(page.getByText(fixture.readerEmail)).toHaveCount(0);
  await page.getByRole("link", { name: `Read: ${unsafe}` }).click();

  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: unsafe }),
  ).toBeVisible();
  await expect(main.getByText(fixture.readerEmail)).toBeVisible();
  await expect(main.getByText("Email not verified")).toBeVisible();
  await expect(main.getByText(/<img src=x onerror=/)).toBeVisible();
  await expect(main.locator("img, b")).toHaveCount(0);
  await expect(main.locator('a[href*="evil.test"]')).toHaveCount(0);
  expect(await page.evaluate(() => "inboxRan" in window)).toBe(false);
  await expect(
    main.getByRole("link", { name: "Reply by email" }),
  ).toHaveAttribute(
    "href",
    `mailto:${fixture.readerEmail}?subject=${encodeURIComponent(`Re: ${unsafe}`)}`,
  );
  await expect(main.getByRole("button", { name: /Delete/ })).toHaveCount(0);
  // The narrowest supported width, with the open count in the menu.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: size.height });
  await expect(
    page.getByRole("link", { name: /^Reader inbox \(/ }),
  ).toHaveCount(1);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBe(0);
  await page.setViewportSize(size);

  const stale = await context.newPage();
  await stale.goto(`/dashboard/inbox/${fixture.id(1)}`);
  // By keyboard: focus stays on the button, which becomes Reopen.
  await main.getByRole("button", { name: "Close message" }).focus();
  await page.keyboard.press("Enter");
  await expect(main.getByText("Message closed.")).toBeVisible();
  const reopen = main.getByRole("button", { name: "Reopen message" });
  await expect(reopen).toBeFocused();
  await expect(reopen).not.toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  await expect(main.getByText("Message reopened.")).toBeVisible();
  expect(fixture.message(1)).toEqual({ edit_version: 3, closed_at: null });

  await stale.getByRole("button", { name: "Close message" }).click();
  await expect(
    stale.getByText(/Someone else changed this message/),
  ).toBeVisible();
  expect(fixture.message(1)?.edit_version).toBe(3);
  await stale.getByRole("button", { name: "Reload message" }).click();
  await expect(
    stale.getByText(/Someone else changed this message/),
  ).toHaveCount(0);
  await stale.getByRole("button", { name: "Close message" }).click();
  await expect(stale.getByText("Message closed.")).toBeVisible();

  // It moves lists, and the way back keeps the Closed list.
  await stale.goto("/dashboard/inbox");
  await expect(
    stale.getByRole("link", { name: `Read: ${plain}` }),
  ).toBeVisible();
  await expect(
    stale.getByRole("link", { name: `Read: ${unsafe}` }),
  ).toHaveCount(0);
  await stale
    .getByRole("navigation", { name: "Filter messages" })
    .getByRole("link", { name: "Closed" })
    .click();
  await stale.getByRole("link", { name: `Read: ${unsafe}` }).click();
  await stale.getByRole("link", { name: "Back to Reader inbox" }).click();
  await expect(stale).toHaveURL(/\/dashboard\/inbox\?state=closed$/);
});

test("an editor is warned before reopening a message past its first year", async ({
  context,
  page,
}) => {
  await setLocalSession(context, fixture.users.editor);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`/dashboard/inbox/${fixture.id(3)}`);
  await expect(page.getByText(/^On or soon after/)).toBeVisible();
  const reopen = page.getByRole("button", { name: "Reopen message" });
  await reopen.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("next daily cleanup");
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBe(0);
  await page.keyboard.press("Escape");
  await expect(reopen).toBeFocused();
  expect(fixture.message(3)?.closed_at).not.toBeNull();
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Reopen message" }).click();
  await expect(page.getByText("Message reopened.")).toBeVisible();
  expect(fixture.message(3)).toEqual({ edit_version: 2, closed_at: null });
});

test("an administrator deletes a message for good, and its link is a 404", async ({
  context,
  page,
}) => {
  await setLocalSession(context, fixture.users.admin);
  const path = `/dashboard/inbox/${fixture.id(2)}`;
  await page.goto(path);
  const remove = page.getByRole("button", { name: "Delete message" });
  await remove.click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Keep message" }).click();
  await expect(remove).toBeFocused();
  expect(fixture.message(2)).not.toBeNull();
  await remove.click();
  await dialog.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page).toHaveURL(/\/dashboard\/inbox\?deleted=1$/);
  await expect(page.getByText("Message deleted.")).toBeVisible();
  expect(fixture.message(2)).toBeNull();
  expect((await page.goto(path))?.status()).toBe(404);
});

test("a bad page link has a safe way back", async ({ context, page }) => {
  await setLocalSession(context, fixture.users.editor);
  await page.goto("/dashboard/inbox?cursor=bad");
  await expect(page.getByText(/Unable to load the reader inbox/)).toBeVisible();
  await page.getByRole("link", { name: "Newest messages" }).click();
  await expect(
    page.getByRole("navigation", { name: "Filter messages" }),
  ).toBeVisible();
});
