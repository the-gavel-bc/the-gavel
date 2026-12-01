import { expect, test, type Page } from "@playwright/test";
import { expectVisibleFocus } from "../support/focus/focus";
import { setLocalSession } from "../support/local-supabase/local-supabase";
import { roleFixture } from "../support/role-fixture/role-fixture";

// Runs through the real local API. pgTAP proves the database rules.
test.describe.configure({ mode: "serial" });
let fixture: ReturnType<typeof roleFixture>;
let pageUrl: string;
test.beforeAll(({}, info) => {
  fixture = roleFixture(info.project.name, "credits");
  fixture.setup();
  fixture.seedCredit();
});
test.afterAll(() => fixture?.cleanup());

async function openPanel(page: Page) {
  await page.goto(
    `/dashboard/admin/members?q=${encodeURIComponent(fixture.invited.email)}`,
  );
  const person = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: fixture.invited.name }) });
  await person.getByText("Author page and credits").click();
  return person;
}
const articleUrl = () =>
  `/articles/${fixture.slug(fixture.articles.published)}`;

test("administrator creates a page, then reviews and connects a credit", async ({
  context,
  page,
}) => {
  const { name, credit } = fixture.invited;
  await page.goto(articleUrl());
  const main = page.getByRole("main");
  await expect(main.getByText(credit).first()).toBeVisible();
  await expect(main.getByRole("link", { name: credit })).toHaveCount(0);

  await setLocalSession(context, fixture.users.admin);
  const person = await openPanel(page);
  // The selected filter's label was once the same color as its background.
  expect(
    await page
      .getByRole("navigation", { name: "Filter people" })
      .getByRole("link", { name: /^All/ })
      .evaluate((link) => getComputedStyle(link).color),
  ).toBe("rgb(255, 255, 255)");
  const create = person.getByRole("button", { name: "Create page" });
  await expect(create).toHaveAttribute("aria-disabled", "true");
  await person.getByRole("checkbox", { name: `I told ${name}` }).check();
  await create.click();
  await expectVisibleFocus(
    person.getByText(`${name} now has a public author page.`),
  );
  const link = person.getByRole("link", { name: "View author page" });
  pageUrl = (await link.getAttribute("href"))!;
  // Creating a page changes the invitation's version. The role control above
  // must use the new one, and changing the role must keep this panel open.
  await person.getByLabel(/^Role for /).selectOption("editor");
  await person.getByRole("button", { name: /^Change role for / }).click();
  await expect(person.locator('[data-role="editor"]')).toBeVisible();
  await expect(link).toBeVisible();

  // The rest uses the keyboard, with the page as narrow as it can be.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  await person
    .getByRole("searchbox", { name: "Name on the article" })
    .fill(credit);
  await page.keyboard.press("Enter");
  const review = person.getByRole("button", {
    name: `Review ${credit}, 1 article`,
  });
  await review.press("Enter");
  await expectVisibleFocus(
    person.getByRole("heading", { name: `Are these ${name}’s articles?` }),
  );
  await expect(person.getByText("All 1 article loaded.")).toBeVisible();
  await expect(
    person.getByRole("link", {
      name: fixture.title(fixture.articles.published),
    }),
  ).toHaveAttribute(
    "href",
    `/dashboard/articles/${fixture.id(fixture.articles.published)}`,
  );
  await expect(person.getByText("permanently erased")).toBeVisible();
  const connect = person.getByRole("button", { name: "Connect credit" });
  await expect(connect).toHaveAttribute("aria-disabled", "true");
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  const row = (await person.boundingBox())!;
  for (const button of await person.getByRole("button").all()) {
    const box = (await button.boundingBox())!;
    // The row hides anything that sticks out, so page overflow is not enough.
    expect(box.x + box.width).toBeLessThanOrEqual(row.x + row.width);
  }
  for (const name of ["Back", "Connect credit"])
    expect(
      (await person.getByRole("button", { name }).boundingBox())!.height,
    ).toBeGreaterThanOrEqual(44);
  await person
    .getByRole("checkbox", { name: "I checked every article" })
    .press("Space");
  await connect.press("Enter");
  await expectVisibleFocus(
    person.getByText(`“${credit}” now links to ${name}’s page.`),
  );
  await expect(
    person.getByRole("button", { name: `Disconnect ${credit}, 1 article` }),
  ).toBeVisible();
  await page.setViewportSize(size);

  // The byline keeps the published spelling.
  await page.goto(articleUrl());
  const byline = main.getByRole("link", { name: credit }).first();
  await expect(byline).toHaveAttribute("href", pageUrl);
  await page.goto(pageUrl);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
  await expect(
    page.getByRole("link", {
      name: fixture.title(fixture.articles.published),
    }),
  ).not.toHaveCount(0);
});

test("the invited person can now be found as a contributor", async ({
  context,
  page,
}) => {
  await setLocalSession(context, fixture.users.admin);
  await page.goto(`/dashboard/articles/${fixture.id(fixture.articles.draft)}`);
  await page.getByRole("button", { name: "Add contributor" }).click();
  await page
    .getByLabel("Contributor 1", { exact: true })
    .fill(fixture.invited.name);
  await expect(
    page.getByRole("option", {
      name: new RegExp(`${fixture.invited.name}.*Not signed in yet`),
    }),
  ).toBeVisible();
});

test("disconnecting a credit and removing the page undo both changes", async ({
  context,
  page,
}) => {
  const { name, credit } = fixture.invited;
  await setLocalSession(context, fixture.users.admin);
  const person = await openPanel(page);
  const dialog = page.getByRole("alertdialog");
  // A role change also updates the version this open panel uses to remove.
  await person.getByLabel(/^Role for /).selectOption("author");
  await person.getByRole("button", { name: /^Change role for / }).click();
  await expect(person.locator('[data-role="author"]')).toBeVisible();
  await person.getByRole("button", { name: `Disconnect ${credit}` }).click();
  await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(person.getByText(`“${credit}” is disconnected.`)).toBeFocused();
  await person.getByRole("button", { name: "Remove page" }).click();
  await expect(dialog).toContainText("its credits will be disconnected");
  await dialog.getByRole("button", { name: "Remove page" }).click();
  await expect(
    person.getByText(`${name}’s author page was removed.`),
  ).toBeFocused();
  await expect(
    person.getByRole("checkbox", { name: /Use their earlier page/ }),
  ).not.toBeChecked();

  await page.goto(articleUrl());
  const main = page.getByRole("main");
  await expect(main.getByText(credit).first()).toBeVisible();
  await expect(main.getByRole("link", { name: credit })).toHaveCount(0);
  expect((await page.goto(pageUrl))!.status()).toBe(404);
});

test("the first sign-in keeps a reused page, its address and its credit", async ({
  browser,
  context,
  page,
}) => {
  const { name, credit, email, user } = fixture.invited;
  await setLocalSession(context, fixture.users.admin);
  const person = await openPanel(page);
  await person.getByRole("checkbox", { name: `I told ${name}` }).check();
  await person
    .getByRole("checkbox", { name: /Use their earlier page/ })
    .check();
  await person.getByRole("button", { name: "Create page" }).click();
  await expect(
    person.getByRole("link", { name: "View author page" }),
  ).toHaveAttribute("href", pageUrl);
  // Reusing a page does not bring its credits back.
  await expect(person.getByText("None yet.")).toBeVisible();
  await person
    .getByRole("searchbox", { name: "Name on the article" })
    .fill(credit);
  await person.getByRole("button", { name: "Search" }).click();
  await person.getByRole("button", { name: `Review ${credit}` }).click();
  await person
    .getByRole("checkbox", { name: "I checked every article" })
    .check();
  await person.getByRole("button", { name: "Connect credit" }).click();
  await expect(
    person.getByRole("button", { name: `Disconnect ${credit}` }),
  ).toBeVisible();

  const personContext = await browser.newContext({
    baseURL: "http://127.0.0.1:3100",
  });
  try {
    await setLocalSession(personContext, user);
    const personPage = await personContext.newPage();
    await personPage.goto("/dashboard");
    await expect(
      personPage.getByRole("heading", { name: "My articles" }),
    ).toBeVisible();
  } finally {
    await personContext.close();
  }

  const main = page.getByRole("main");
  await page.goto(articleUrl());
  await expect(
    main.getByRole("link", { name: credit }).first(),
  ).toHaveAttribute("href", pageUrl);
  expect((await page.goto(pageUrl))!.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(
    page.locator('meta[name="robots"][content*="noindex"]'),
  ).toHaveCount(0);

  // They are a member now, so the same credit is managed from their member row.
  const member = await openPanel(page);
  await expect(member.getByText(email)).toBeVisible();
  await expect(member.getByText("Not signed in yet")).toHaveCount(0);
  await member.getByRole("button", { name: `Disconnect ${credit}` }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Disconnect", exact: true })
    .click();
  await expect(member.getByText(`“${credit}” is disconnected.`)).toBeFocused();
  await page.goto(articleUrl());
  await expect(main.getByText(credit).first()).toBeVisible();
  await expect(main.getByRole("link", { name: credit })).toHaveCount(0);
});

test("editors and authors cannot open these tools", async ({
  context,
  page,
}) => {
  for (const user of [fixture.users.editor, fixture.users.author]) {
    await setLocalSession(context, user);
    await page.goto("/dashboard/admin/members");
    await expect(
      page.getByText("Administrator access required."),
    ).toBeVisible();
    await expect(page.getByText("Author page and credits")).toHaveCount(0);
  }
});
