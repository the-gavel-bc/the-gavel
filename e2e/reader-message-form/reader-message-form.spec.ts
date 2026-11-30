import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { dbContainer } from "../support/db-container/db-container";

// The limits on new messages are shared by every reader, so these tests run
// alone and remove only their own messages.
test.describe.configure({ mode: "serial" });
const email = "form-e2e@example.com";
const path = "/letters/how-to-submit";
const sql = (statement: string) =>
  execFileSync(
    "docker",
    [
      ...["exec", "-i", dbContainer(), "psql", "-U", "postgres"],
      ...["-d", "postgres", "-XAtq", "-v", "ON_ERROR_STOP=1"],
    ],
    { input: statement, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
  ).trim();
const clear = () =>
  sql(`delete from private.reader_messages where sender_email='${email}';`);
const stored = () =>
  JSON.parse(
    sql(`select coalesce(json_agg(json_build_object('kind',kind,'name',sender_name,
      'subject',subject,'body',body) order by created_at),'[]')
      from private.reader_messages where sender_email='${email}';`),
  ) as { kind: string; name: string; subject: string; body: string }[];

test.beforeEach(() => {
  clear();
  if (sql("select count(*) from private.reader_messages;") !== "0")
    throw new Error("Reader messages exist; refusing to test their limits.");
});
test.afterAll(() => clear());

async function fillIn(page: Page, subject: string, address = email) {
  await page
    .getByLabel("Message type")
    .selectOption({ label: "Letter to the Editor" });
  await page.getByLabel("Your name").fill("Renée O’Neil");
  await page.getByLabel("Your email address").fill(address);
  await page.getByLabel("Subject").fill(subject);
  await page
    .getByLabel("Message", { exact: true })
    .fill("Line one.\n\n<b>Line two</b>");
}
const send = (page: Page) => page.getByRole("button", { name: "Send message" });
const saved = (subject: string) => ({
  kind: "letter",
  name: "Renée O’Neil",
  subject,
  body: "Line one.\n\n<b>Line two</b>",
});
const overflow = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );

for (const javaScriptEnabled of [true, false])
  test(
    `a reader fixes a mistake and sends a message (JavaScript: ${javaScriptEnabled})`,
    { tag: "@exclusive" },
    async ({ browser }, info) => {
      const context = await browser.newContext({
        ...info.project.use,
        javaScriptEnabled,
        viewport: { width: 320, height: 800 },
      });
      try {
        const page = await context.newPage();
        const problems: string[] = [];
        page.on("console", (message) => {
          if (message.type() === "error") problems.push(message.text());
        });
        page.on("pageerror", (error) => problems.push(error.message));
        await page.goto(path, { waitUntil: "networkidle" });
        expect(await overflow(page)).toBe(0);
        await fillIn(page, "First try", "reader@");
        await send(page).click();
        const alert = page.getByRole("main").getByRole("alert");
        await expect(alert).toContainText("There is a problem");
        await expect(alert).toBeFocused();
        await expect(page.getByLabel("Your name")).toHaveValue("Renée O’Neil");
        await expect(page.getByLabel("Message type")).toHaveValue("letter");
        await expect(page.getByLabel("Message", { exact: true })).toHaveValue(
          "Line one.\n\n<b>Line two</b>",
        );
        expect(stored()).toEqual([]);
        expect(await overflow(page)).toBe(0);

        await alert.getByRole("link", { name: /Your email address/ }).click();
        const address = page.getByLabel("Your email address");
        await expect(address).toBeFocused();
        await address.fill(email);
        await send(page).click();
        const done = page
          .getByRole("status")
          .filter({ hasText: "Message sent" });
        await expect(done).toBeFocused();
        expect(stored()).toEqual([saved("First try")]);
        expect(new URL(page.url()).search).toBe("");
        await expect(page.getByText(email)).toHaveCount(0);

        // A new message gets its own ID, so it is not refused.
        await page.getByRole("link", { name: "Send another message" }).click();
        await fillIn(page, "Second message");
        await send(page).click();
        await expect(done).toBeVisible();
        expect(stored().map((message) => message.subject)).toEqual([
          "First try",
          "Second message",
        ]);
        expect(problems).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );

test(
  "a lost reply is retried without saving the message twice",
  { tag: "@exclusive" },
  async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    await fillIn(page, "Lost reply");
    let lose = true;
    await page.route(`**${path}`, async (route) => {
      if (route.request().method() !== "POST" || !lose) return route.continue();
      lose = false;
      // The server saves the message, but the browser never hears back.
      await route.fetch();
      await route.abort("connectionreset");
    });
    await send(page).focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByText("We could not confirm that your message was sent"),
    ).toBeVisible();
    await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(0);
    expect(stored()).toEqual([saved("Lost reply")]);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Message sent")).toBeVisible();
    expect(stored()).toEqual([saved("Lost reply")]);
  },
);

test(
  "a full day keeps the reader's text and saves nothing",
  { tag: "@exclusive" },
  async ({ page }) => {
    sql(`insert into private.reader_messages(request_id,kind,sender_name,sender_email,subject,body,created_at)
      select gen_random_uuid(),'question','Reader','${email}','Seeded','Message.',now()-interval '1 hour'
      from generate_series(1,20);`);
    await page.goto(path, { waitUntil: "networkidle" });
    await fillIn(page, "One too many");
    await send(page).click();
    await expect(
      page.getByText(/reached our limit for new messages/),
    ).toBeVisible();
    await expect(page.getByLabel("Subject")).toHaveValue("One too many");
    expect(stored()).toHaveLength(20);
  },
);

test(
  "a filled hidden field saves nothing, then lets a real reader send",
  { tag: "@exclusive" },
  async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    await fillIn(page, "Autofilled");
    const trap = page.locator('input[name="leave_blank"]');
    await trap.evaluate((input: HTMLInputElement) => (input.value = "x"));
    await send(page).click();
    await expect(page.getByText(/hidden field/)).toBeVisible();
    expect(stored()).toEqual([]);
    await expect(trap).toHaveValue("");
    await send(page).click();
    await expect(page.getByText("Message sent")).toBeVisible();
    expect(stored()).toEqual([saved("Autofilled")]);
  },
);

test(
  "a firewall block keeps the message, and a later retry sends it once",
  { tag: "@exclusive" },
  async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    await fillIn(page, "Blocked");
    let blocked = true;
    // Vercel answers before the site does, so the request never reaches it.
    await page.route(`**${path}`, (route) =>
      route.request().method() === "POST" && blocked
        ? route.fulfill({
            status: 429,
            contentType: "text/plain",
            body: "Too Many Requests",
          })
        : route.continue(),
    );
    await send(page).click();
    const retry = page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    await expect(page.getByText(/wait 10 minutes/)).toBeVisible();
    await expect(page.getByText("Line one.")).toBeVisible();
    await retry.click();
    await expect(page.getByText("Sending your message…")).toHaveCount(0);
    await expect(retry).toBeVisible();
    expect(stored()).toEqual([]);
    blocked = false;
    await retry.click();
    await expect(page.getByText("Message sent")).toBeVisible();
    expect(stored()).toEqual([saved("Blocked")]);
  },
);
